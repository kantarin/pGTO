# pGTO — offline preflop explorer + trainer

เครื่องมือดูเรนจ์และฝึก preflop แบบ **ออฟไลน์ 100%** — มีสองเกมให้เลือก

* **Cash 6-max · 100bb · ไม่มี ante** (ค่าเริ่มต้น)
* **MTT 8-max · 40bb · ante 12.5%**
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
| **Library** | ดูสปอตทั้งหมดของเกมที่เลือก (cash 25 / MTT 42) พร้อม thumbnail 13×13 ของเรนจ์ กดเข้าไปดูได้ทันที |
| **Strategy** | หน้าหลัก: โต๊ะ 6 หรือ 8 ที่นั่งตามเกม, pot/action bar, ตาราง 13×13, การ์ด combo, 5 โหมดดูข้อมูล, แก้เรนจ์ได้ |
| **Postflop** | แถบเลือกไพ่ **Flop / Turn / River** (คลิกช่องเพื่อเลือก/เปลี่ยนทีละใบ) + วิเคราะห์ทุกถนน: equity จริง, pot odds, SPR, made hand, draw/outs, เส้นที่โมเดลแนะนำ, **ตาราง 13×13 บนบอร์ดนั้น** (Strategy / EV / Equity ต่อมือ) และ **โหลดผล solver จริง** มาทับได้ (ดูด้านล่าง) |
| **Trainer** | สุ่มสปอต + สุ่มมือ ให้เลือกแอ็กชัน แล้วตรวจกับ mix ของชาร์ต (มีคีย์ลัด) |
| **Drills** | Range recall: ระบายเรนจ์จากความจำ แล้วได้คะแนน F1 / precision / recall |
| **Play & Explain** | เล่นมือ preflop กับบอทที่เล่นตามชาร์ต แล้วอ่านคำอธิบายว่าทำไมแต่ละที่นั่งทำแบบนั้น |
| **Leak Finder** | สรุปจุดอ่อนจากประวัติฝึกของคุณเอง (พับมากเกิน, เปิดมือที่ไม่ควรเปิด, สปอตที่แม่นน้อย ฯลฯ) |

### สลับเกม

การ์ดเกมมุมซ้ายบน → **⇄ Change game** เลือกเกมได้ทันที แต่ละเกมมี spot tree ของตัวเอง
เรนจ์ที่แก้ของแต่ละเกมแยกกัน (คีย์เก็บเป็น `gameId|nodeId`) และจำสปอตล่าสุดของแต่ละเกมไว้
เกมที่เลือกจะถูกจำไว้ เปิดใหม่ครั้งหน้าก็อยู่เกมเดิม

### ในหน้า Strategy

* **โต๊ะตามเกม** — 6 ที่นั่ง (cash) หรือ 8 ที่นั่ง (MTT) กดที่นั่งที่มีประวัติเพื่อย้อนกลับไปจุดตัดสินใจของที่นั่งนั้น
* **แถบ mix** — ความถี่ระดับเรนจ์ (ถ่วงน้ำหนักด้วย combos) กดแถบเพื่อเดินไปตาม tree
  (ขนาด open/3-bet เปลี่ยนตามเกม: cash 2.5bb, MTT 2.2bb)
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

### โหลดผล solver จริง (Import)

หน้า **Postflop** → ปุ่ม **Load solve** (มุมขวาบน) → เลือกไฟล์ `.json` หรือวางข้อความลงช่อง
ผลที่โหลดจะ **ผูกกับบอร์ดที่เปิดอยู่** (`game|บอร์ด`) แล้ว:

* ตาราง 13×13 เปลี่ยนไปใช้ mix จากไฟล์จริง (ไม่ใช่โมเดล) — มือที่ไม่อยู่ในไฟล์จะเป็นช่องมืด
* เหนือตารางขึ้นแผง `SOLVER` พร้อมความถี่ของเรนจ์ทั้งช่วง แยกทุกแอ็กชัน/ขนาด (แบบเดียวกับลิสต์ซ้ายมือของ Peak)
* แท็บ Equity ยังเป็นมอนติคาร์โลของ pGTO (เขียนกำกับไว้), แท็บ EV จะขึ้นว่า "no EV in this file" เพราะดัมป์ของ TexasSolver มีแต่ strategy
* ปุ่ม **Remove** เอาผลออก; เปลี่ยนบอร์ดแล้วผลของบอร์ดเก่าก็จะซ่อนเอง (คนละบอร์ดเก็บคนละอัน, จำไว้ในเครื่อง)

รองรับ 2 ฟอร์แมต:

```json
// 1) TexasSolver / TexasHoldemSolverJava  (set_dump_rounds 2 → dump_result out.json)
{ "player": 0, "actions": ["CHECK", "BET 5.0"],
  "strategy": { "AsKs": [0.4, 0.6], "7s2h": [1, 0] }, "childrens": { } }

// 2) pGTO (เขียนเองได้, มี board/pot/spot ในไฟล์)
{ "format": "pgto-solve/1", "board": "Ks7d2c", "spot": "BTN|BB", "pot": 6.5,
  "actions": [{ "label": "Check" }, { "label": "Bet 2.1 (33%)", "size": 2.1 }],
  "strategy": { "AKs": { "x": 0.15, "r": 0.85 } } }
```

combo ระดับดอก (`AsKs`) จะถูกยุบเป็นมือ 169 แบบให้อัตโนมัติ, ชื่อแอ็กชัน (`CHECK/BET 4.0/CALL/FOLD/ALLIN`)
แปลงเป็นสีของตารางให้เอง ไฟล์ถูกอ่านในเครื่องล้วน ๆ (`FileReader`) ไม่มีการอัปโหลด — เปิดจาก `file://` ก็ใช้ได้
มีไฟล์ตัวอย่างที่ `samples/solver-example.json` (เป็น **ตัวอย่างที่เขียนมือ** ไม่ใช่ผล solve จริง)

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
| 🟢 **Authored chart** | เรนจ์เปิด (RFI) ของทุกตำแหน่ง เขียนมือต่อมือแยกตามเกม: cash 6-max 100bb และ MTT 8-max 40bb |
| 🟡 **Modeled** | สปอตป้องกันการ raise, 3-bet, 4-bet, BB vs limp — สร้างจากเรนจ์เปิดด้วยโมเดล equity + playability |
| 🔵 **Your edit** | คุณแก้เองในตาราง (เก็บในเครื่อง) |

ตัวเลขที่ **คำนวณจริง** (ไม่ใช่การกุ):

* **Equity** — ใช้ 7-card evaluator ที่เขียนเอง + Monte Carlo (ค่าเริ่มต้น 3,000 samples/มือ, seed คงที่ → ผลซ้ำได้)
  ทดสอบแล้วตรงกับ brute-force 20,000 มือ และค่า equity มาตรฐาน (AA vs random = 85.1%, 72o = 34.7%, AA vs KK ≈ 83%)
* **Equity บนบอร์ด (postflop)** — Monte Carlo บน runout จริง: ไพ่ที่เหลือทั้งหมดแจกแบบสุ่ม, เทียบ 7-card evaluator ทั้งสองฝั่ง
  (flop 2,000 runouts ≈ 30–60 ms) บอร์ดถูกตัดไพ่ออกจากเด็คให้อัตโนมัติ
* **Pot / to-call / จำนวนเงิน raise** — คำนวณจากโครงสร้างเกมจริง
* **% เรนจ์ / combos** — ถ่วงน้ำหนักด้วย combos จริง (คู่ = 6, suited = 4, offsuit = 12)

ตัวเลขที่ **เป็นโมเดล** (เปิดเผยสมมติฐาน):

* **EV** — `EV(fold)=0`, `EV(call)=eq·real·(pot+toCall) − toCall`,
  `EV(raise)=f·pot + (1−f)·(eq_called·real·pot_called − ต้นทุน)`
  โดย `f` (fold equity) และ `real` (equity realisation) ตั้งได้ใน ⚙
* **เรนจ์ป้องกัน** — เรียงมือตาม equity vs random + โบนัส suited/connector แล้วตัดที่ % เป้าหมาย
  (รูปทรงใกล้ของจริง แต่ไม่มี blocker effect หรือ node locking แบบ solver)
* **ตาราง 13×13 บนบอร์ด** — equity ต่อ hand class เป็นของจริง (Monte Carlo ต่อ combo แล้วเฉลี่ย) ส่วน mix/EV เป็นโมเดลเดียวกับด้านบน
* **คำแนะนำ postflop** — โมเดลการสอน (ไม่ใช่ solver): ใช้ equity จริง + ราคาที่ต้องจ่าย (pot odds) + texture + จำนวน outs
  เป็นเกณฑ์ตัดสิน fold / call / raise / check / bet พร้อมเหตุผลทีละข้อ (ดู `NOTES.md` §7)

ถ้าต้องการตัวเลขจริง ให้ import ผลจาก PioSOLVER / TexasSolver / GTO Wizard export เข้ามาที่สปอตนั้น
(ดูรูปแบบใน `NOTES.md`)

---

## โครงสร้างโปรเจกต์

```
index.html              shell + ทุกหน้าจอ
css/app.css             ธีมมืดทั้งหมด
js/poker.js             ไพ่, 169 hand classes, 7-card evaluator, ตัวแปลง range
js/equity.js            Monte Carlo equity engine (ไม่ใช้ Web Worker → เปิดจาก file:// ได้)
js/charts.js            นิยามเกม (GAME_DEFS) + โมเดลเรนจ์ + สร้าง spot tree ของแต่ละเกม
js/data/equity-random.js  ตาราง equity vs random (สร้างด้วย tools/gen_equity_table.js)
js/model.js             query เรนจ์, navigation, EV model, cache
js/postflop.js          โพสต์ฟลอป: ระบุ made hand / draw / texture, equity บนบอร์ด, pot odds, โมเดลคำแนะนำ
js/solver.js            อ่านผล solver (TexasSolver dump / pGTO JSON) → mix 169 มือ + ความถี่ของเรนจ์
js/store.js             localStorage (เรนจ์ที่แก้, ประวัติ, ค่าตั้ง, backup)
js/ui.js                matrix renderer, tooltip, modal, toast
js/views/*.js           แต่ละหน้าจอ (strategy, postflop, trainer, drills, play, leaks, library)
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

* ไม่มี **solver** postflop — equity เป็นของจริง แต่คำแนะนำเป็น heuristic ไม่มี bet-size tree หรือ equilibrium
* ไม่มี multiway pot (ทุกโหนดคิดแบบ heads-up: ผู้เล่นคนเดียวเจอ opener)
* มีสองเกมตายตัว: cash 6-max 100bb และ MTT 8-max 40bb (เพิ่มเกมใหม่ = เพิ่ม entry ใน `GAME_DEFS`)
* ยังไม่มี depth อื่น (15/25/60bb) และยังไม่มี HU / 9-max
* สีของ combo ทั้ง 4 ไม่ต่างกัน (เพราะใช้เรนจ์ระดับ "มือ" ไม่ใช่ระดับ "ดอก")
* ไม่มี solver ในตัว — ใส่ข้อมูลจริงผ่าน Import (เฉพาะ strategy; ไฟล์ที่ให้ EV มาด้วยยังไม่แสดง EV)
* ไฟล์ที่ import ใช้เฉพาะโหนดบนสุด — ยังไม่เดินไล่ `childrens` ไปถนนถัดไปอัตโนมัติ

Roadmap ที่ทำต่อได้ง่าย: เพิ่ม depth อื่น ๆ (25/60bb) และ 9-max, import ทั้งไฟล์,
export ชาร์ตเป็นรูป, ซิงก์ผ่านไฟล์ backup

---

## English summary

**pGTO** is a self-contained, offline range explorer, trainer and postflop analyzer with two games:
**cash 6-max 100bb (no ante)** and **MTT 8-max 40bb (12.5% ante)**. Open `index.html` directly —
no build step, no dependencies, no network calls. Switch games from the card in the top-left;
each game keeps its own range edits, last spot and history.

Each game ships a trainable spot tree (cash 25 / MTT 42 nodes: opens, facing opens, facing 3-bets,
BB vs limp), a real
Monte Carlo equity engine (correct 7-card evaluator), a documented EV model with adjustable
assumptions, an in-grid range editor with local persistence, JSON import for solver output,
plus a trainer, range-recall drills, a play-and-explain mode and a leak finder built from your
own history. A **Postflop** screen plays a hand out street by street with exact board-aware equity,
pot odds, draws/outs and a documented heuristic for the line, plus a per-board 13×13 grid.
**Real solver numbers can be imported**: load a TexasSolver `output_result.json` (or the small
pGTO JSON format) and that board's grid is drawn from the file's own mixes, with a Peak-style
range action list above it. All data stays in `localStorage`.

Open ranges are hand-authored for this build; defensive ranges are generated by an equity +
playability model and are **not** solver output — every spot is badged with its provenance.
