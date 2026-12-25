FROM node:22-alpine

WORKDIR /app

# dépendances racine (sat), client, serveur
COPY package.json package-lock.json ./
RUN npm install
COPY client/package.json client/package-lock.json ./client/
RUN npm --prefix client install
COPY server/package.json server/package-lock.json ./server/
RUN npm --prefix server install

# sources + build du client
COPY shared ./shared
COPY client ./client
COPY server ./server
RUN npm --prefix client run build

ENV PORT=2567
EXPOSE 2567

CMD ["npm", "--prefix", "server", "start"]
