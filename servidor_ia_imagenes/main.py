# pip install pika requests
import os, sys, json
from io import BytesIO

import pika
import requests
from io import  BytesIO
import tensorflow as tf

RABBIT_URL = os.getenv("RABBIT_URL", "amqp://julian:password@localhost:5672/%2F")
EXCHANGE = "cv.topic"
QUEUE = "inferencia.clasificacion"

def load_image_from_url(url):
    response = requests.get(url)
    response.raise_for_status()
    img = tf.keras.utils.load_img(BytesIO(response.content), target_size=(224, 224))
    return img

def main():
    params = pika.URLParameters(RABBIT_URL)
    conn = pika.BlockingConnection(params)
    ch = conn.channel()

    # Si la cola ya existe con durable/args (DLX, etc.), NO la redefinimos.
    # Solo verificamos que exista:
    try:
        ch.queue_declare(queue=QUEUE, passive=True)
    except pika.exceptions.ChannelClosedByBroker:
        # No existe: la creamos con durable=True (sin cambiar args si ya existiera)
        ch = conn.channel()
        ch.queue_declare(queue=QUEUE, durable=True)
        # Si necesitás binding, asegura el exchange y bind:
        ch.exchange_declare(exchange=EXCHANGE, exchange_type='topic', durable=True)
        ch.queue_bind(queue=QUEUE, exchange=EXCHANGE, routing_key="inferencia.clasificacion")

    ch.basic_qos(prefetch_count=1)
    model = tf.keras.models.load_model("models/cats_dogs_finetuned_FT.keras")
    def callback(ch, method, properties, body):
        try:
            print(f"[x] RK={method.routing_key} corr={getattr(properties, 'correlation_id', None)}")
            
            #print serverFile + image
            print(" [.] Received message:", body)

            # Extraigo la informacion del mensaje de RabbitMQ
            msg = json.loads(body)
            image = msg['imageUrl']
            serverFile = msg['serverFile']
            modeIA = msg['modelType']
            jobId = msg['jobId']
            
            img = load_image_from_url(serverFile + image)
            img = tf.keras.utils.img_to_array(img) / 255.0
            img = tf.expand_dims(img, axis=0) # shape: (1, 224, 224, 3)

            prob = model.predict(img)[0][0]
            label = "Perro 🐶" if prob >= 0.5 else "Gato 🐱"
            print(label)
            
            if properties.reply_to:
                response = {
                    "jobId": jobId,
                    "label": label,
                    "image": image,
                    "probability": float(prob)
                }
                ch.basic_publish(
                    exchange='',  # respuestas RPC se hacen directo a la cola
                    routing_key=properties.reply_to,
                    body=json.dumps(response),
                    properties=pika.BasicProperties(
                        correlation_id=properties.correlation_id
                    )
                )
        except Exception as e:
            print("[!] Error parsing message:", e)

        finally:
            ch.basic_ack(delivery_tag=method.delivery_tag)
    ch.basic_consume(queue=QUEUE, on_message_callback=callback, auto_ack=False)
    print(" [*] Waiting for messages. CTRL+C para salir")
    ch.start_consuming()

if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("Interrupted")
        try:
            sys.exit(0)
        except SystemExit:
            os._exit(0)
