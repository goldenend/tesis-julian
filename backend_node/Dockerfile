FROM node:24

WORKDIR /usr/src/app

# Install dependencies first (leveraging docker cache)
COPY package.json package-lock.json* ./
RUN npm install --production

COPY . .

RUN mkdir -p public/images && \
    chmod 755 public && \
    chmod 777 public/images

EXPOSE 3000
CMD ["npm", "start"]
