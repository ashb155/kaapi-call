FROM node:24-alpine

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build

RUN mkdir -p /app/data/media/notes /app/data/media/memories /app/data/media/stories /app/data/media/tts

ENV NODE_ENV=production
ENV TZ=Asia/Kolkata
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

EXPOSE 3000

CMD ["npm", "run", "start"]
