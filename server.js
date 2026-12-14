#!/usr/bin/env node
"use strict";

const { createServer } = require("./src/server.js");

const port = Number(process.env.PORT) || 3710;
const server = createServer();

server.listen(port, () => {
  console.log(`Euron SubtitleForge running at http://localhost:${port}`);
});