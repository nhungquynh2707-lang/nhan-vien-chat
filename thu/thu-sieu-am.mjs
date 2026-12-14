// SIEU_AM=1: tin đầu có 2 dòng giá; ảnh 1 → khách nhận chữ + ảnh 5D + video + QR; ảnh 2 khi chưa trả → không gọi Gemini, chỉ xin tiền;
// chủ shop nhắn "đã nhận tiền 1 ảnh" → bot không tạm dừng và dựng ảnh 2; không bản nào đạt → không gửi ảnh; không bật SIEU_AM → không có công cụ.
// Giả Claude (ANTHROPIC_BASE_URL), Gemini (GEMINI_URL), Facebook (GRAPH_URL) trên cùng máy chủ giả. Cần ffmpeg và ffprobe trên máy.
import { execFileSync } from "child_process";
import crypto from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import { chayBot, wait, ok } from "./chung.mjs";

const vol = fs.mkdtempSync(path.join(os.tmpdir(), "thu-sieu-am-"));
const png = path.join(vol, "gia.png");
execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=pink:s=640x480", "-frames:v", "1", png]);
const PNG64 = fs.readFileSync(png).toString("base64");
const md5 = (f) => crypto.createHash("md5").update(fs.readFileSync(f)).digest("hex");
const cho = async (dk, ms) => { for (let t = 0; t < ms && !dk(); t += 500) await wait(500); };

const tra = (content, stop_reason = "end_turn") => ({ body: { id: "msg_1", type: "message", role: "assistant", model: "gia", content, stop_reason, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } });
let hoiTruoc = false, che = 0, vung = 0, gemini = 0, geminiDung = true, cham = 0, chamBan = 1, tools = null;
const gui = []; // tin bot gửi khách
const fb = (q, body) => {
  if (q.url.startsWith("/v1beta/models/")) {
    gemini++;
    geminiDung &&= q.headers["x-goog-api-key"] === "gia" && body.includes("inline_data") && body.includes("5D HDlive");
    return { body: { candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: PNG64 } }] } }] } };
  }
  if (q.url.startsWith("/v1/messages")) {
    const b = JSON.parse(body);
    const khoi = [b.messages.at(-1).content].flat().map((k) => (typeof k === "string" ? { type: "text", text: k } : k));
    const chu = khoi.filter((k) => k.type === "text").map((k) => k.text).join("\n");
    if (chu.startsWith("KHOANH VÙNG")) { vung++; return tra([{ type: "text", text: JSON.stringify({ trai: 0.25, tren: 0.25, phai: 0.75, duoi: 0.75 }) }]); }
    if (chu.startsWith("CHE THÔNG TIN")) { che++; return tra([{ type: "text", text: JSON.stringify({ vung: [{ trai: 0, tren: 0, phai: 0.5, duoi: 0.1 }] }) }]); }
    if (chu.startsWith("ẢNH GỐC")) { cham++; return tra([{ type: "text", text: JSON.stringify({ ly_do: "giả", ban: chamBan }) }]); }
    tools ??= b.tools.map((t) => t.name);
    if (khoi.some((k) => k.type === "tool_result")) return tra([{ type: "text", text: "[KHÔNG TRẢ LỜI]" }]);
    const goi = (input) => tra([{ type: "tool_use", id: "tu_" + Math.random().toString(36).slice(2), name: "dung_sieu_am", input: { thu_tu_anh: [], lam_lai: false, yeu_cau: "", ...input } }], "tool_use");
    if (chu.includes("có mẫu không")) return tra([{ type: "text", text: "Dạ em gửi mình xem mẫu ạ [GỬI MẪU]" }]);
    if (chu.includes("làm lại đi")) return goi({ lam_lai: true });
    if (chu.includes("cho bé cười")) return goi({ yeu_cau: "bé cười" });
    const soAnh = khoi.filter((k) => k.type === "image").length;
    if (hoiTruoc && soAnh) return tra([{ type: "text", text: "Dạ mình đồng ý thì nhắn em ok để em làm luôn nhé" }]);
    if (chu.trim().endsWith("ok")) return goi({ thu_tu_anh: [1] });
    if (soAnh) return tra([...(chu.includes("khách còn nợ") ? [] : []),
      { type: "tool_use", id: "tu_" + Math.random().toString(36).slice(2), name: "dung_sieu_am", input: { thu_tu_anh: [...Array(soAnh).keys()].map((i) => i + 1), lam_lai: false, yeu_cau: "" } }], "tool_use");
    // Claude thật được dặn gửi nguyên văn đoạn <<< >>> đầu tiên của kịch bản: giả bằng cách chép đúng đoạn đó
    const sys = [b.system].flat().map((s) => s.text ?? s).join("\n");
    return tra([{ type: "text", text: sys.match(/<<<\n([\s\S]*?)\n>>>/)[1] }]);
  }
  if (q.url.includes("/me/messages")) {
    if ((q.headers["content-type"] || "").startsWith("multipart")) {
      gui.push({ to: JSON.parse(body.match(/name="recipient"\r\n\r\n(.*)\r\n/)[1]).id, loai: body.match(/"type":"(image|video)"/)[1], tep: body.match(/filename="([^"]+)"/)[1], meta: body.includes('"metadata":"ai-bot"') });
    } else {
      const j = JSON.parse(body);
      if (j.message?.text) gui.push({ to: j.recipient.id, loai: "text", text: j.message.text });
    }
  }
  return {};
};

const b = await chayBot({ port: 3996, fbPort: 3986, fb, env: { SIEU_AM: "1", SIEU_AM_CHO_PHUT: "0.3", SHOP_FILE: "shop-sieuam.txt", ANTHROPIC_BASE_URL: "http://localhost:3986",
  GEMINI_URL: "http://localhost:3986", GEMINI_API_KEY: "gia", RAILWAY_VOLUME_MOUNT_PATH: vol } });
const anh1 = "http://localhost:3996/anh/tren-tay-1.jpg", anh2 = "http://localhost:3996/anh/be-doi.jpg";
const cua = (id) => gui.filter((g) => g.to === id);
const tom = (ds) => ds.map((g) => (g.loai === "text" ? "chữ" : `${g.loai}:${g.tep}`)).join(" | ");
const viec = (id) => fs.readdirSync(path.join(vol, "sieu-am")).filter((n) => n.startsWith(id + "-")).map((n) => path.join(vol, "sieu-am", n));

const qr = (key) => fetch(`http://localhost:3996/qr?key=${key}`, { method: "POST", headers: { "content-type": "image/png" }, body: fs.readFileSync(png) }).then((r) => r.status);
ok((await qr("sai")) === 403 && (await qr("thu")) === 200 && fs.existsSync(path.join(vol, "qr-sieu-am.png")), "trang /qr: sai mã bị chặn, đúng mã thì lưu mã QR vào Volume");

await b.khach("A", "chào shop");
await b.khach("C", "chào shop");
await wait(12000);
ok(cua("A").length === 1 && cua("A")[0].text.includes("👉 Giá dịch vụ là 40k 1 ảnh ạ!\n👉 Thanh toán sau khi nhận kết quả"), "tin đầu có nguyên văn 2 dòng giá");
ok(tools.includes("dung_sieu_am"), "bật SIEU_AM: Claude có công cụ dung_sieu_am");

await b.anh("A", anh1);
await cho(() => cua("A").at(-1)?.tep === "qr-sieu-am.png", 60000);
ok(tom(cua("A").slice(1)) === "chữ | image:sau.jpg | video:video.mp4 | chữ | image:qr-sieu-am.png" && cua("A").every((g) => g.loai === "text" || g.meta),
  "ảnh 1: khách nhận chữ chờ + ảnh 5D + video + lời xin tiền + QR (tệp tải lên có nhãn ai-bot) – " + tom(cua("A").slice(1)));
ok(gemini === 3 && geminiDung && cham === 1, `ảnh 1: gọi Gemini 3 bản (đúng khóa, câu lệnh, ảnh), Opus chấm 1 lần (gemini ${gemini}, chấm ${cham})`);
const v1 = viec("A")[0];
const [w, h, dai] = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height:format=duration", "-of", "csv=p=0:s=,", path.join(v1, "video.mp4")]).toString().trim().split(/[,\s]+/);
ok(w === "720" && h === "1280" && Math.abs(Number(dai) - 10) < 0.2, `video 720x1280 dài 10 giây (${w}x${h}, ${dai}s)`);
ok(md5(path.join(v1, "sau.png")) === md5(path.join(v1, "l1-ban1.png")), "ảnh gửi khách đúng là bản Opus chọn (cũng là ảnh sau trong video)");
// Khung 25%–75% nới 3% mỗi phía = 56% mỗi chiều ảnh gốc; ảnh dán lại vẫn đúng cỡ ảnh gốc
const kt = (f) => execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=width,height", "-of", "csv=p=0", f]).toString().trim();
const [bw, bh] = kt(path.join(v1, "be.png")).split(",").map(Number), [gw, gh] = kt(path.join(v1, "goc.png")).split(",").map(Number);
ok(vung === 1 && Math.abs(bw - 0.56 * gw) <= 3 && Math.abs(bh - 0.56 * gh) <= 3 && kt(path.join(v1, "l1-ban1.png")) === `${gw},${gh}`, `chỉ gửi vùng em bé cho Gemini rồi dán lại đủ khung (vùng ${bw}x${bh}, ảnh ${kt(path.join(v1, "l1-ban1.png"))})`);
ok(cua("A").at(-2).text.includes("40k"), "lời xin tiền ảnh 1: 40k");

let n = cua("A").length;
await b.anh("A", anh2);
await cho(() => cua("A").length >= n + 2, 20000);
await wait(1000);
ok(gemini === 3 && tom(cua("A").slice(n)) === "chữ | image:qr-sieu-am.png" && cua("A")[n].text.includes("40k"), "ảnh 2 khi chưa trả: không gọi Gemini, chỉ xin 40k + gửi lại QR – " + tom(cua("A").slice(n)));
ok(viec("A").length === 2, "ảnh 2 đã được tải về giữ lại ngay");

n = cua("A").length;
await b.trang("A", "đã nhận tiền 1 ảnh");
await cho(() => cua("A").slice(n).some((g) => g.tep === "qr-sieu-am.png"), 60000);
ok(!/tạm dừng AI\] khách A/.test(b.log()) && /chủ shop báo đã nhận tiền 1 ảnh của khách A/.test(b.log()), "chủ shop nhắn \"đã nhận tiền 1 ảnh\": bot không tạm dừng");
ok(gemini === 6 && tom(cua("A").slice(n)) === "image:sau.jpg | video:video.mp4 | chữ | image:qr-sieu-am.png", "…và dựng, gửi ảnh 2 – " + tom(cua("A").slice(n)));

n = cua("A").length;
await b.anh("A", anh1);
await wait(13000);
ok(gemini === 6 && cua("A").length === n, "gửi lại ảnh đã làm: không làm, không tính tiền lần nữa");

// Chủ shop đăng ký nhận báo (sai mã thì không)
await b.khach("CHU", "#chushop sai");
await b.khach("CHU2", "#chushop thu");
await wait(1500);
ok(cua("CHU2").length === 1 && /chủ shop/.test(cua("CHU2")[0].text), "chủ shop nhắn \"#chushop <mã>\": được ghi nhận, bot không trả lời bằng AI");

// Khách chê ảnh: làm lại miễn phí 1 lần, lần 2 thì chuyển chủ shop (và báo chủ shop)
n = cua("A").length;
await b.khach("A", "xấu quá làm lại đi");
await cho(() => cua("A").slice(n).some((g) => g.loai === "video"), 60000);
await wait(1500);
ok(gemini === 9 && tom(cua("A").slice(n)) === "image:sau.jpg | video:video.mp4 | chữ | image:qr-sieu-am.png" && /làm lại/.test(cua("A").find((g, i) => i >= n && g.loai === "text")?.text) && /40k/.test(cua("A").find((g, i) => i >= n && g.loai === "text")?.text),
  "khách chê: làm lại 1 lần, không tính thêm tiền (vẫn nợ 40k) – " + tom(cua("A").slice(n)));
n = cua("A").length;
await b.khach("A", "vẫn xấu làm lại đi");
await cho(() => /tạm dừng AI\] khách A/.test(b.log()), 20000);
await wait(1500);
ok(gemini === 9 && /shop xem/.test(cua("A").at(-1)?.text) && cua("CHU2").some((g) => /🔔.*A/.test(g.text)) && !cua("CHU").some((g) => /🔔/.test(g.text || "")), "chê lần 2: không làm nữa, chuyển chủ shop và báo chủ shop qua Messenger");

// Khách gửi nhiều ảnh một lần: chỉ làm 1 ảnh
await b.anhs("E", [anh1, anh2]);
await cho(() => cua("E").some((g) => g.tep === "qr-sieu-am.png"), 60000);
ok(viec("E").length === 1 && gemini === 12 && cua("E").filter((g) => g.loai === "image" && g.tep === "sau.jpg").length === 1, "khách gửi 2 ảnh một lần: chỉ dựng 1 ảnh");

// Khách xin chỉnh ảnh khi đang nợ: lưu yêu cầu, xin tiền, chưa dựng
n = cua("E").length;
await b.khach("E", "cho bé cười được không");
await cho(() => cua("E").length >= n + 2, 20000);
await wait(1000);
ok(gemini === 12 && /yêu cầu chỉnh/.test(cua("E")[n]?.text) && viec("E").some((d) => fs.existsSync(path.join(d, "yeu-cau.txt"))), "khách xin chỉnh ảnh (đang nợ): lưu yêu cầu, xin tiền, chưa dựng");

// Khách nhắn trong lúc đang dựng (bot chờ đủ 18 giây trước khi gửi): bot vẫn trả lời, rồi mới gửi ảnh
await b.anh("F", anh1);
await cho(() => cua("F").length >= 1, 20000);
await b.khach("F", "xong chưa em");
await cho(() => cua("F").some((g) => g.tep === "sau.jpg"), 60000);
const iTraLoi = cua("F").findIndex((g, i) => i >= 1 && g.loai === "text"), iAnh = cua("F").findIndex((g) => g.tep === "sau.jpg");
ok(iTraLoi > 0 && iTraLoi < iAnh, "khách nhắn lúc đang dựng: bot trả lời ngay, ảnh gửi sau – " + tom(cua("F")));

chamBan = 0;
const g0 = gemini, c0 = cham;
await b.anh("B", anh1);
await cho(() => /gửi giúp em ảnh khác/.test(cua("B").at(-1)?.text), 60000);
ok(gemini === g0 + 6 && cham === c0 + 2 && !cua("B").some((g) => g.loai !== "text") && !/tạm dừng AI\] khách B/.test(b.log()), "không bản nào đạt (2 lần): không gửi ảnh, nhờ khách gửi ảnh khác, không tạm dừng");

chamBan = 1;
const lamLai = (key, khach) => fetch(`http://localhost:3996/lam-lai?key=${key}&khach=${khach}`).then((r) => r.status);
ok((await lamLai("sai", "B")) === 403 && (await lamLai("thu", "khongco")) === 404 && (await lamLai("thu", "B")) === 200, "trang /lam-lai: sai mã bị chặn, khách không có ảnh báo 404");
await cho(() => cua("B").some((g) => g.tep === "sau.jpg"), 60000);
ok(cua("B").some((g) => g.tep === "sau.jpg") && cua("B").some((g) => g.tep === "qr-sieu-am.png"), "chủ shop mở /lam-lai: bot dựng lại ảnh gần nhất và gửi khách");

await b.trang("C", "Đã nhận được tiền 80.000đ nhé");
await b.trang("C", "da nhan tien");
await b.trang("C", "Dạ chị chờ em chút nhé");
await wait(1000);
ok(che >= 1 && fs.existsSync(path.join(v1, "goc-mo.png")) && fs.existsSync(path.join(v1, "sau-mo.png")), "video dùng ảnh đã làm mờ chữ (che " + che + ")");
// Khách hỏi mẫu: bot gửi chữ (bỏ dấu [GỬI MẪU]) rồi video mẫu chủ shop đã chọn
fs.mkdirSync(path.join(vol, "mau-sieu-am"), { recursive: true });
fs.copyFileSync(path.join(v1, "video.mp4"), path.join(vol, "mau-sieu-am", "1.mp4"));
await b.khach("G", "có mẫu không");
await cho(() => cua("G").some((g) => g.loai === "video"), 20000);
ok(tom(cua("G")).endsWith("chữ | video:1.mp4") && !cua("G").some((g) => /GỬI MẪU/.test(g.text || "")), "khách hỏi mẫu: gửi chữ rồi video mẫu – " + tom(cua("G")));
// Hỏi trước: khách gửi ảnh thì chưa dựng; khách nhắn "ok" thì dựng đúng ảnh vừa gửi ở tin trước
hoiTruoc = true;
const gH = gemini;
await b.anh("H", anh1);
await cho(() => cua("H").length, 30000);
await wait(3000);
ok(gemini === gH && !viec("H").length && tom(cua("H")) === "chữ", "gửi ảnh: bot chỉ hỏi, chưa dựng – " + tom(cua("H")));
await b.khach("H", "ok");
await cho(() => cua("H").some((g) => g.loai === "video"), 60000);
ok(viec("H").length === 1 && cua("H").some((g) => g.loai === "image" && g.tep === "sau.jpg"), "khách ok: dựng ảnh vừa gửi – " + tom(cua("H")));
const log = b.log();
b.tat();
ok(/đã nhận tiền 2 ảnh của khách C/.test(log) && /đã nhận tiền hết ảnh của khách C/.test(log), "đọc số tiền 80.000đ = 2 ảnh; không ghi số = trả hết");
ok(/tạm dừng AI\] khách C: chủ shop tự trả lời/.test(log), "tin thường của chủ shop vẫn tạm dừng bot (2 phút)");
console.log(log.split("\n").filter((l) => /siêu âm|tạm dừng|Lỗi|lỗi|Error/.test(l)).join("\n"));

// Không bật SIEU_AM: không có công cụ
let tools2 = null;
const b2 = await chayBot({ port: 3997, fbPort: 3987, env: { ANTHROPIC_BASE_URL: "http://localhost:3987", RAILWAY_VOLUME_MOUNT_PATH: vol },
  fb: (q, body) => (q.url.startsWith("/v1/messages") ? ((tools2 = JSON.parse(body).tools.map((t) => t.name)), tra([{ type: "text", text: "Dạ" }])) : {}) });
await b2.khach("D", "chào shop");
await wait(12000);
b2.tat();
ok(tools2 && !tools2.includes("dung_sieu_am"), "không bật SIEU_AM: không có công cụ dung_sieu_am");
fs.rmSync(vol, { recursive: true, force: true });
