# pGTO — offline preflop explorer + trainer

เครื่องมือดูเรนจ์และฝึก preflop แบบ **ออฟไลน์ 100%** สำหรับ MTT 8-max (40bb, ante 12.5%)
ทำหน้าตาและฟีเจอร์หลักตามสไตล์ Peak GTO แต่รันในเครื่องคุณเอง ไม่มีเซิร์ฟเวอร์ ไม่มีบัญชี ไม่มีเน็ต

> ⚠️ นี่เป็น **เครื่องมือส่วนตัวเพื่อการศึกษา** ไม่ใช่ผลิตภัณฑ์เชิงพาณิชย์ และไม่ใช่ซอฟต์แวร์ solver
> ข้อมูลเรนจ์ที่ให้มาเป็น "ชาร์ตที่เขียนขึ้น + โมเดล" ไม่ใช่ผล solve จริง (อ่านหัวข้อ *ที่มาของข้อมูล* ด้านล่าง)

---

## เปิดใช้งาน

**วิธีที่ง่ายที่สุด:** ดับเบิลคลิก `index.html` — เปิดได้เลยจาก `file://` (ไม่ต้อง build, ไม่ต้อง `npm install`)

ถ้าอยากเปิดผ่านเซิร์ฟเวอร์ในเครื่อง (แนะนำถ้าใช้ Safari หรืออยากให้จำค่าได้แน่นอน):

```bash
node tools/serve.js        # → http://localhost:8123
# หรือ
python3 -m http.server 8123
```

ข้อมูลทุกอย่าง (เรนจ์ที่แก้, ประวัติฝึก, ค่าตั้ง) เก็บใน `localStorage` ของเบราว์เซอร์
ย้ายเครื่องได้ด้วย ⚙ → Backup → Download file

---

## มีอะไรบ้าง

| หน้า | ทำอะไรได้ |
|---|---|
| **Library** | ดูสปอตทั้ง 42 แบบ พร้อม thumbnail 13×13 ของเรนจ์ กดเข้าไปดูได้ทันที |
| **Strategy** | หน้าหลัก: โต๊ะ 8 ที่นั่ง, pot/action bar, ตาราง 13×13, การ์ด combo, 5 โหมดดูข้อมูล, แก้เรนจ์ได้ |
| **Trainer** | สุ่มสปอต + สุ่มมือ ให้เลือกแอ็กชัน แล้วตรวจกับ mix ของชาร์ต (มีคีย์ลัด) |
| **Drills** | Range recall: ระบายเรนจ์จากความจำ แล้วได้คะแนน F1 / precision / recall |
| **Play & Explain** | เล่นมือ preflop กับบอทที่เล่นตามชาร์ต แล้วอ่านคำอธิบายว่าทำไมแต่ละที่นั่งทำแบบนั้น |
| **Leak Finder** | สรุปจุดอ่อนจากประวัติฝึกของคุณเอง (พับมากเกิน, เปิดมือที่ไม่ควรเปิด, สปอตที่แม่นน้อย ฯลฯ) |

### ในหน้า Strategy

* **โต๊ะ 8 ที่นั่ง** — กดที่นั่งที่มีประวัติเพื่อย้อนกลับไปจุดตัดสินใจของที่นั่งนั้น
* **แถบ mix** — ความถี่ระดับเรนจ์ (ถ่วงน้ำหนักด้วย combos) กดแถบเพื่อเดินไปตาม tree
* **ตาราง 13×13** — สีแดง = raise, เขียว = call, ฟ้า = fold, เทา = check
* **โหมดตาราง**
  * `Strategy` — สีตาม mix
  * `Strategy + EV` — สีตาม mix + ตัวเลข EV ที่ชาร์ต "เสียไป" จากการ mix
  * `EV` — EV ดีที่สุดต่อมือ (bb)
  * `Equity` — equity จริงของแต่ละมือ (มอนติคาร์โล) เทียบกับเรนจ์ของคู่ต่อสู้
  * `Aggregate` — สรุปเรนจ์, % เปิดของแต่ละที่นั่ง, equity ของเรนจ์
* **แก้เรนจ์** — `✎ Edit this range` → เลือก action ที่จะ "ระบาย" → คลิกช่อง (Shift+คลิก = 50%)
  บันทึกอัตโนมัติในเครื่อง ป้ายจะเปลี่ยนเป็น `Your edit`
* **Import** — วาง JSON จาก solver (หรือจากที่อื่น) ใส่สปอตนั้นได้โดยตรง

### คีย์ลัด

| ปุ่ม | หน้า | ทำอะไร |
|---|---|---|
| `← ↑ → ↓` | Strategy | เลื่อนเลือกมือในตาราง |
| `1` `2` `3` | Strategy | เลือกแอ็กชันที่ 1/2/3 แล้วเดินไปโหนดถัดไป |
| `F` `C` `R` | Trainer | ตอบ Fold / Call(Check) / Raise |
| `Space` | Trainer | ข้อถัดไป |
| `Esc` | ทุกหน้า | ปิดหน้าต่าง |

---

## ที่มาของข้อมูล (สำคัญ)

ทุกสปอตมีป้ายบอกที่มา:

| ป้าย | ความหมาย |
|---|---|
| 🟢 **Authored chart** | เรนจ์เปิด (RFI) ของทั้ง 7 ตำแหน่ง เขียนมือต่อมือสำหรับ 8-max / 40bb / ante 12.5% |
| 🟡 **Modeled** | สปอตป้องกันการ raise, 3-bet, 4-bet, BB vs limp — สร้างจากเรนจ์เปิดด้วยโมเดล equity + playability |
| 🔵 **Your edit** | คุณแก้เองในตาราง (เก็บในเครื่อง) |

ตัวเลขที่ **คำนวณจริง** (ไม่ใช่การกุ):

* **Equity** — ใช้ 7-card evaluator ที่เขียนเอง + Monte Carlo (ค่าเริ่มต้น 3,000 samples/มือ, seed คงที่ → ผลซ้ำได้)
  ทดสอบแล้วตรงกับ brute-force 20,000 มือ และค่า equity มาตรฐาน (AA vs random = 85.1%, 72o = 34.7%, AA vs KK ≈ 83%)
* **Pot / to-call / จำนวนเงิน raise** — คำนวณจากโครงสร้างเกมจริง
* **% เรนจ์ / combos** — ถ่วงน้ำหนักด้วย combos จริง (คู่ = 6, suited = 4, offsuit = 12)

ตัวเลขที่ **เป็นโมเดล** (เปิดเผยสมมติฐาน):

* **EV** — `EV(fold)=0`, `EV(call)=eq·real·(pot+toCall) − toCall`,
  `EV(raise)=f·pot + (1−f)·(eq_called·real·pot_called − ต้นทุน)`
  โดย `f` (fold equity) และ `real` (equity realisation) ตั้งได้ใน ⚙
* **เรนจ์ป้องกัน** — เรียงมือตาม equity vs random + โบนัส suited/connector แล้วตัดที่ % เป้าหมาย
  (รูปทรงใกล้ของจริง แต่ไม่มี blocker effect หรือ node locking แบบ solver)

ถ้าต้องการตัวเลขจริง ให้ import ผลจาก PioSOLVER / TexasSolver / GTO Wizard export เข้ามาที่สปอตนั้น
(ดูรูปแบบใน `NOTES.md`)

---

## โครงสร้างโปรเจกต์

```
index.html              shell + ทุกหน้าจอ
css/app.css             ธีมมืดทั้งหมด
js/poker.js             ไพ่, 169 hand classes, 7-card evaluator, ตัวแปลง range
js/equity.js            Monte Carlo equity engine (ไม่ใช้ Web Worker → เปิดจาก file:// ได้)
js/charts.js            โมเดลเรนจ์ + สร้าง spot tree 42 โหนด
js/data/equity-random.js  ตาราง equity vs random (สร้างด้วย tools/gen_equity_table.js)
js/model.js             query เรนจ์, navigation, EV model, cache
js/store.js             localStorage (เรนจ์ที่แก้, ประวัติ, ค่าตั้ง, backup)
js/ui.js                matrix renderer, tooltip, modal, toast
js/views/*.js           แต่ละหน้าจอ
tools/serve.js          static server จิ๋ว (ไม่มี dependency)
tools/gen_equity_table.js
tests/                  ชุดทดสอบ (evaluator + smoke test ทุกหน้าจอด้วย jsdom)
```

## ทดสอบ

```bash
npm install          # ครั้งแรกเท่านั้น (jsdom)
npm test
```

ชุดทดสอบจะ boot `index.html` จริงใน jsdom แล้วไล่กดทุกหน้า: matrix, เดิน tree, 5 โหมด,
แก้เรนจ์, import, settings, trainer, drills, play, leaks, equity engine

## ข้อจำกัด (ตั้งใจ)

* ไม่มี postflop — จบมือเมื่อ action preflop ปิด
* ไม่มี multiway pot (โหนดคิดแบบผู้เล่นคนเดียวเจอ opener)
* ยังมีเกมเดียว: MTT 8-max / 40bb / ante 12.5%
* สีของ combo ทั้ง 4 ไม่ต่างกัน (เพราะใช้เรนจ์ระดับ "มือ" ไม่ใช่ระดับ "ดอก")
* ไม่มี solver ในตัว — ใส่ข้อมูลจริงผ่าน Import

Roadmap ที่ทำต่อได้ง่าย: เพิ่ม depth 15/25/60/100bb,เพิ่มเกม 6-max, import ทั้งไฟล์,
export ชาร์ตเป็นรูป, ซิงก์ผ่านไฟล์ backup

---

## English summary

**pGTO** is a self-contained, offline preflop range explorer and trainer for 8-max MTTs
(40bb, 12.5% ante). Open `index.html` directly — no build step, no dependencies, no network calls.

It ships a trainable spot tree (42 nodes: opens, facing opens, facing 3-bets, BB vs limp), a real
Monte Carlo equity engine (correct 7-card evaluator), a documented EV model with adjustable
assumptions, an in-grid range editor with local persistence, JSON import for solver output,
plus a trainer, range-recall drills, a play-and-explain mode and a leak finder built from your
own history. All data stays in `localStorage`.

Open ranges are hand-authored for this build; defensive ranges are generated by an equity +
playability model and are **not** solver output — every spot is badged with its provenance.
