// mensajeria.js
import amqp from "amqplib";
import { v4 as uuid } from "uuid";


const RABBIT_URL = process.env.RABBIT_URL || "amqp://julian:password@localhost:5672/%2F";
const EXCHANGE = "cv.topic";
const DEFAULT_TIMEOUT_MS = 15000; // 15s

let conn = null;
let ch = null;
let replyQueue = null;
const pending = new Map(); // correlationId -> { resolve, reject, timer }

/**
 * Inicia conexión y canal, asegura exchange y crea una cola de reply exclusiva.
 * Devuelve publishJob y close.
 */
export async function initMessaging() {
  conn = await amqp.connect(RABBIT_URL);
  // Canal confirm para publisher confirms
  ch = await conn.createConfirmChannel();

  await ch.assertExchange(EXCHANGE, "topic", { durable: true });

  // Cola exclusiva para respuestas RPC
  const q = await ch.assertQueue("", { exclusive: true });
  replyQueue = q.queue;

  // Consumidor para la cola de replies
  await ch.consume(
    replyQueue,
    (msg) => {
      if (!msg) return;
      const corrId = msg.properties.correlationId;
      if (!corrId) {
        ch.ack(msg);
        return;
      }
      const handlers = pending.get(corrId);
      if (!handlers) {
        // No hay quien espere (posible timeout) -> ack y descartar
        ch.ack(msg);
        return;
      }
      const { resolve, timer } = handlers;
      clearTimeout(timer);
      pending.delete(corrId);

      try {
        const payload = JSON.parse(msg.content.toString());
        resolve(payload);
      } catch (err) {
        handlers.reject(err);
      } finally {
        ch.ack(msg);
      }
    },
    { noAck: false }
  );

  // Mensaje no enrutado (mandatory + return)
  ch.on("return", (msg) => {
    console.error("[publisher] Mensaje no enrutado:", msg.fields.routingKey, msg.content.toString());
  });

  // Cierre ordenado
  async function close() {
    try {
      await ch.close();
    } catch (e) {}
    try {
      await conn.close();
    } catch (e) {}
    // Rechazar pendientes
    for (const [corrId, { reject, timer }] of pending) {
      clearTimeout(timer);
      reject(new Error("connection closed before response"));
    }
    pending.clear();
  }

  return { publishJob, close, _internal: { conn, ch, replyQueue } };
}

/**
 * Publica un job y devuelve { jobId, response }.
 * response es una Promise que se resuelve cuando llegue la respuesta con el mismo correlationId.
 * opts.timeoutMs para personalizar timeout.
 */
export async function publishJob({ modelType = "clasificacion", imageUrl, serverFile, extra = {} } = {}, opts = {}) {
  if (!ch) throw new Error("Messaging not initialized. Call initMessaging() first.");

  const routingKey = `inferencia.${modelType}`;
  const jobId = uuid();
  const correlationId = uuid();

  const payload = {
    jobId,
    modelType,
    imageUrl,
    serverFile,
    extra,
    createdAt: new Date().toISOString(),
    schema: "cv.job@v1",
  };

  // Preparar promesa de respuesta RPC
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  let timer;
  const response = new Promise((resolve, reject) => {
    timer = setTimeout(() => {
      pending.delete(correlationId);
      reject(new Error("timeout waiting for inference response"));
    }, timeoutMs);

    pending.set(correlationId, { resolve, reject, timer });
  });

  // Publicar con confirm callback
  await new Promise((resolve, reject) => {
    ch.publish(
      EXCHANGE,
      routingKey,
      Buffer.from(JSON.stringify(payload)),
      {
        persistent: true,
        contentType: "application/json",
        messageId: jobId,
        correlationId: correlationId,
        replyTo: replyQueue,
        mandatory: true,
      },
      (err) => {
        if (err) {
          // Si publish falla, limpiar pending y rechazar
          const p = pending.get(correlationId);
          if (p) {
            clearTimeout(p.timer);
            pending.delete(correlationId);
            p.reject(err);
          }
          return reject(err);
        }
        resolve();
      }
    );
  });

  return { jobId, response };
}
