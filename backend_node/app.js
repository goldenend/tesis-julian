// server.js (tu main)
import express from 'express';
import { initMessaging } from './mensajeria.js';
import multer from 'multer';
import fs from 'fs'
import path from 'path';


const app = express();
const port = process.env.PORT || 3000;

const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, 'public/images')
  },
  filename: function (req, file, cb) {
    const extencion = file.mimetype.split('/')[1]
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9)
    cb(null, `${file.fieldname}-${uniqueSuffix}.${extencion}`)
  }
})

const uploader = multer({ storage: storage });

const validateIsImage = (req, res, next) => {
  if (!req.file) {
    return res.status(400).json({ message: 'No se ha subido ningún archivo.' });
  }

  if (!req.file.mimetype.startsWith('image/')) {
    return res.status(400).json({ message: 'El archivo subido no es una imagen.' });
  }

  next();
}

const { publishJob, close } = await initMessaging();
app.use(express.json())
app.use(express.static('public'))

app.get('/', (req, res) => {

  res.sendFile(path.join(process.cwd(), 'public/index.html'));
});

// ejecutamos el formulario primero pasando por el middleware que limpia las imagnes 
// y despues carga por multer la nueva imagen
app.post('/send/image', clearImagesFolder, uploader.single('image'), validateIsImage,  async (req, res) => {
    const hostForWorkers = process.env.WEB_HOST || `http://localhost:${port}`;
    const data = await publishJob({
      modelType: 'clasificacion',
      imageUrl: req.file.filename,
      serverFile: `${hostForWorkers}/images/`,
      extra: { topK: 5 },
    });

    const { jobId, response } = data

    try {
      const result = await response;
      return res.status(200).json({
        message: 'Imagen procesada correctamente',
        label: result.label,
        image: result.image,
      })
    } catch (error) {
      res.status(504).json({
        jobId,
        message: 'Error procesando la imagen',
        error: error.message
      })
    }
  });

/* Middleware para limpiar la carpeta de imagenes */
// esto puede traer problemas si hay muchas peticiones al mismo tiempo
// por varios usuarios
// el dia de mañana se debera usar un proceso de limpieza aparte temporizado
function clearImagesFolder(req, res, next) {
    // borramos todas las imagenes cuando se llama a la ruta home
  const folder = path.join(process.cwd(), 'public/images');

  fs.readdir(folder, (err, files) => {
    if (err) return console.error('Error leyendo carpeta:', err);

    files.forEach(file => {
      const filePath = path.join(folder, file);

      fs.unlink(filePath, (err) => {
        if (err) console.error(`Error eliminando ${file}:`, err);
        else console.log(`Eliminado: ${file}`);
      });
    });
  });


  next();
}

app.get('/health', (_req, res) => res.json({ ok: true }));

const server = app.listen(port, () => {
  console.log(`escuchando en el puerto ${port}`);
});

// apagado prolijo
process.on('SIGINT', async () => { await close(); server.close(() => process.exit(0)); });
process.on('SIGTERM', async () => { await close(); server.close(() => process.exit(0)); });
