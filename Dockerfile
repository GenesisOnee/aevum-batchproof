FROM node:24-alpine
WORKDIR /app
COPY service.mjs server.mjs ./
COPY public ./public
USER node
EXPOSE 8080
CMD ["node","server.mjs"]
