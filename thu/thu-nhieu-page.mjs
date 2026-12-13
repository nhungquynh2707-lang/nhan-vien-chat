// Thử một bot nhiều page, không cần Facebook/Claude/Pancake thật: node thu/thu-nhieu-page.mjs
// Giả 3 dịch vụ trên một cổng, chạy bot.js với 2 mã page, gửi tin chốt đơn từ 2 page,
// rồi kiểm: mỗi khách được trả lời và gắn nhãn Pancake bằng đúng mã page của mình.
import http from "node:http";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const GIA = 4999, BOT = 4998, BI_MAT = "sec";
const daGoi = []; // [đường dẫn, mã đã dùng]
const tra = (r, o) => { r.setHeader("content-type", "application/json"); r.end(JSON.stringify(o)); };
const gia = http.createServer((q, r) => {
  let b = ""; q.on("data", (c) => (b += c)); q.on("end", () => {
    const u = new URL(q.url, "http://x"), ma = u.searchParams.get("access_token") || u.searchParams.get("page_access_token") || new URLSearchParams(b).get("access_token");
    daGoi.push([u.pathname, ma]);
    if (u.pathname.endsWith("/debug_token")) return tra(r, { data: { is_valid: true, profile_id: { tokA: "P1", tokB: "P2" }[ma] } });
    if (u.pathname.endsWith("/v1/messages")) return tra(r, { id: "m", type: "message", role: "assistant", model: "x", content: [{ type: "text", text: "Dạ! Để em chuẩn bị và gửi luôn ạ." }], stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 } });
    if (u.pathname.endsWith("/tags") && q.method === "GET") return tra(r, { tags: [{ id: 7, text: "chưa lưu" }] });
    tra(r, { success: true });
  });
}).listen(GIA);

const thuMuc = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const tam = fs.mkdtempSync(path.join(os.tmpdir(), "thu-nhieu-page-")); // state.json tạm, không đụng dữ liệu thật
const G = `http://localhost:${GIA}`;
const bot = spawn(process.execPath, [path.join(thuMuc, "bot.js")], {
  env: { PATH: process.env.PATH, PORT: String(BOT), RAILWAY_VOLUME_MOUNT_PATH: tam, GRAPH_URL: G, ANTHROPIC_BASE_URL: G, PANCAKE_API_URL: `${G}/pk/v1/pages`,
    ANTHROPIC_API_KEY: "x", APP_SECRET: BI_MAT, VERIFY_TOKEN: "v", PAGE_ACCESS_TOKEN: "tokA", PAGE_ACCESS_TOKEN_2: "tokB", PANCAKE_TOKEN: "pkA", PANCAKE_TOKEN_2: "pkB" },
  stdio: ["ignore", "pipe", "pipe"],
});
let log = ""; bot.stdout.on("data", (d) => (log += d)); bot.stderr.on("data", (d) => (log += d));
const cho = (ms) => new Promise((r) => setTimeout(r, ms));
await cho(1500);

// Gửi ngay khi bot vừa chạy: bot phải chờ nạp mã xong rồi mới trả lời
for (const [trang, khach] of [["P1", "111"], ["P2", "222"]]) {
  const body = JSON.stringify({ object: "page", entry: [{ id: trang, messaging: [{ sender: { id: khach }, recipient: { id: trang }, message: { mid: "m" + khach, text: "lấy 1 hũ" } }] }] });
  await fetch(`http://localhost:${BOT}/webhook`, { method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": "sha256=" + crypto.createHmac("sha256", BI_MAT).update(body).digest("hex") }, body });
}
await cho(25000);
bot.kill(); gia.close(); fs.rmSync(tam, { recursive: true, force: true });

const co = (duong, ma) => daGoi.some(([d, m]) => d.includes(duong) && m === ma);
const kiem = [
  ["page 1 trả lời bằng mã page 1", co("/me/messages", "tokA")],
  ["page 2 trả lời bằng mã page 2", co("/me/messages", "tokB")],
  ["page 2 không bị trả lời bằng mã page 1 sai chỗ", !daGoi.some(([d, m]) => d.includes("/P2/") && m === "pkA")],
  ["Pancake page 1 gắn nhãn đúng page, đúng mã", co("/pk/v1/pages/P1/conversations/P1_111/tags", "pkA")],
  ["Pancake page 2 gắn nhãn đúng page, đúng mã", co("/pk/v1/pages/P2/conversations/P2_222/tags", "pkB")],
  ["bot tự đăng ký nhận tin cho page 2", co("/P2/subscribed_apps", "tokB")],
];
for (const [ten, ok] of kiem) console.log(ok ? "ĐẠT " : "HỎNG", ten);
if (kiem.some(([, ok]) => !ok)) { console.log("--- nhật ký bot ---\n" + log); process.exit(1); }
