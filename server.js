const http = require('node:http');
const { initDatabase } = require('./src/db');
const { createApp } = require('./src/app');

const PORT = Number(process.env.PORT) || 5500;
const HOST = process.env.HOST || '127.0.0.1';

const db = initDatabase();
const app = createApp(db);
const server = http.createServer(app);

server.listen(PORT, HOST, () => {
  console.log(`Mobile Book Lending Web App listening at http://${HOST}:${PORT}`);
});
