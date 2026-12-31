/*
 * demo-server.js — PhoneBox 自动刷新 demo 的零依赖本地服务器（仅用于取证/复现）
 * ------------------------------------------------------------------
 * 作用：
 *   1) 静态托管本目录（dashboard.html 等）；
 *   2) 每次浏览器请求 dashboard.html 都记一条命中（含时间戳）；
 *   3) /hits 返回命中数，/reset-hits 清零。
 *
 * 为什么需要它：Edge(Chromium) 把工具栏和网页放在不同的无障碍窗口里，
 *   AutoJs6 选择器默认只查活动窗口，点了工具栏“刷新”后脚本可能读不到网页里的数字。
 *   HTTP 命中是比无障碍回读更确定的“页面确实被重新加载”的证据。
 *
 * 用法（Termux / 任意 Node 18+）：
 *   node demo-server.js            # 监听 127.0.0.1:8080
 *   手机浏览器打开 http://127.0.0.1:8080/dashboard.html
 *   另开：curl http://127.0.0.1:8080/hits
 */
"use strict";
const http = require("http");
const fs = require("fs");
const path = require("path");

const ROOT = __dirname;
const PORT = parseInt(process.env.PORT || "8080", 10);
const HOST = "127.0.0.1";
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".mp4": "video/mp4"
};

const hits = []; // { t, url }

const server = http.createServer((req, res) => {
  const urlPath = (req.url || "/").split("?")[0];

  if (urlPath === "/hits") {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    return res.end(JSON.stringify({ dashboardHits: hits.length, hits: hits }));
  }
  if (urlPath === "/reset-hits") {
    hits.length = 0;
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    return res.end(JSON.stringify({ reset: true, dashboardHits: 0 }));
  }

  let rel = urlPath === "/" ? "/dashboard.html" : urlPath;
  const file = path.join(ROOT, decodeURIComponent(rel));
  if (!file.startsWith(ROOT)) {
    res.writeHead(403);
    return res.end("forbidden");
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      return res.end("not found: " + rel);
    }
    if (rel.endsWith("dashboard.html")) {
      hits.push({ t: new Date().toISOString(), url: req.url });
    }
    res.writeHead(200, {
      "Content-Type": TYPES[path.extname(file).toLowerCase()] || "application/octet-stream",
      "Cache-Control": "no-store"
    });
    res.end(data);
  });
});

server.listen(PORT, HOST, () => {
  console.log("phonebox demo-server on http://" + HOST + ":" + PORT + " root=" + ROOT);
});
