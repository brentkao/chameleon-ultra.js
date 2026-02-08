# Chameleon Ultra.js - 專案架構分析

## 📋 專案概述

**Chameleon Ultra.js** 是一個 JavaScript SDK，用於與 ChameleonUltra RFID 讀卡器硬體進行通訊。它支援多種連接方式（Web Bluetooth、Web Serial、Node.js Serial Port），並提供完整的 RFID 卡片掃描、讀寫、加密破解等功能。

核心功能：
- **多協議支援**：HF (13.56MHz) 和 LF (低頻) 卡片
- **卡片類型**：Mifare Classic、NTAG、EM410X、HID Prox 等
- **讀寫操作**：掃描、讀取、寫入卡片資料
- **加密破解**：Darkside、Nested、Hard Nested 等攻擊方法
- **卡片模擬**：將資料寫入設備進行卡片模擬

---

## 🏗️ 系統架構

### 整體架構流程

```
應用層 (User Application)
    ↓
ChameleonUltra 核心類 (Main SDK)
    ↓
適配器層 (Adapter Plugins)
    ├─ SerialPortAdapter (Node.js)
    ├─ WebbleAdapter (Web Bluetooth)
    └─ WebserialAdapter (Web Serial)
    ↓
傳輸層 (Serial/BLE/WebSerial)
    ↓
硬體設備 (ChameleonUltra/ChameleonNano)
```

### 核心模組組成

| 模組 | 檔案 | 功能描述 |
|------|------|---------|
| **Core** | `ChameleonUltra.ts` | 主類，所有命令的入口點 (5093 行) |
| **Types** | `types.ts` | TypeScript 類型定義 |
| **Enums** | `enums.ts` | 列舉定義（命令、模式、卡片類型等） |
| **Decoder** | `decoder.ts` | 回應資料解析器（375 行） |
| **Helper** | `helper.ts` | 輔助函數（加密、中介軟體等） |
| **Events** | `EventEmitter.ts`, `EventAsyncGenerator.ts` | 事件驅動機制 |
| **Adapters** | `plugin/` 目錄 | 傳輸層適配器 |

---

## 🔄 資料流處理架構

### 1. **RFID 卡片识别流程**

```
┌─────────────────────┐
│ 掃描卡片请求        │ cmdHf14aScan()
└──────────┬──────────┘
           ↓
┌─────────────────────┐
│ 發送 HF14A_SCAN 命令│ Cmd = 2000
└──────────┬──────────┘
           ↓
┌─────────────────────────────────────┐
│ 設備回應 (Buffer 格式)              │
│ uidlen[1]|uid[n]|atqa[2]|          │
│ sak[1]|atslen[1]|ats[n]            │
└──────────┬──────────────────────────┘
           ↓
┌──────────────────────────────────┐
│ Hf14aAntiColl.fromCmd2000()      │ 解码器类
│ - 解析 UID 長度                  │
│ - 提取 UID 資料                  │
│ - 解析 ATQA (應答超時)           │
│ - 解析 SAK (選擇應答)            │
│ - 解析 ATS (防碶撐資訊)          │
└──────────┬──────────────────────┘
           ↓
┌─────────────────────────────────────┐
│ 返回卡片資訊物件陣列                │
│ {uid: Buffer, atqa: Buffer,         │
│  sak: Buffer, ats: Buffer}          │
└─────────────────────────────────────┘
```

### 2. **Mifare Classic 卡片資料結構**

```
卡片佈局 (1K 版本 = 64 字節)
┌─────────────────────────────────────────────┐
│ Sector 0 (Block 0-3)                        │
├─────────────────────────────────────────────┤
│ Block 0  (UID + Check Digit + BCC)    [16] │
│ Block 1  (資料)                        [16] │
│ Block 2  (資料)                        [16] │
│ Block 3  (KeyA[6] + AC[4] + KeyB[6])  [16] │
├─────────────────────────────────────────────┤
│ ... 更多 Sector (類似結構) ...              │
└─────────────────────────────────────────────┘

命令對應：
- MF1_READ_ONE_BLOCK   (Cmd: 2008) → 讀取 16 字節
- MF1_WRITE_ONE_BLOCK  (Cmd: 2009) → 寫入 16 字節
- MF1_AUTH_ONE_KEY_BLOCK (Cmd: 2007) → 密鑰驗證
```

### 3. **卡片資料解碼器鏈**

```typescript
// 主要的 Decoder 類

class Hf14aAntiColl {
  uid: Buffer        // 卡片帮一標識 (4, 7, 10 字節)
  atqa: Buffer       // 應答 (2 字節)
  sak: Buffer        // 選擇應答 (1 字節)
  ats: Buffer        // 防碶撐資訊 (可變長度)
}

class Mf1EmuData {
  antiColl: Hf14aAntiColl  // 卡片識別資訊
  settings: Mf1EmuSettings // 卡片設定
  body: Buffer             // 卡片資料 (64/320 字節)
}

class SlotInfo {
  hfTagType: TagType   // HF (13.56MHz) 卡片類型
  lfTagType: TagType   // LF (低頻) 卡片類型
}

class BatteryInfo {
  voltage: number      // 電池電壓 (mV)
  level: number        // 電池電量 (%)
}
```

---

## 📈 支援的卡片格式與對應結構

### 1. **HF (高頻 13.56MHz) 卡片**

| 卡片類型 | TagType | 標沙 | 資料結構 | 應用場景 |
|---------|---------|------|---------|---------|
| **Mifare Classic 1K** | 1001 | 1024 字節 | 16 Sector × 4 Block | NFC 卡片、門禅卡 |
| **Mifare Classic 4K** | 1002 | 4096 字節 | 32+8 Sector | 大容量卡片 |
| **Mifare Plus** | 1004 | 1024/4096 字節 | 相容 Classic 結構 | 安全增強卡片 |
| **NTAG 216** | 2001 | 180 字節 | 45 Page × 4 字節 | RFID 標籤 |
| **NTAG 213** | 2000 | 64 字節 | 16 Page × 4 字節 | 小型 RFID 標籤 |
| **NTAG 217** | 2002 | 256 字節 | 64 Page × 4 字節 | 中型 RFID 標籤 |

### 2. **LF (低頻) 卡片**

| 卡片類型 | TagType | 頻率 | 編碼 | 應用 |
|---------|---------|------|------|------|
| **EM410X** | 100 | 125 KHz | Manchester | 門禅卡、ID 卡 |
| **HID Prox** | 101 | 125 KHz | HID 格式 | 企業門禅 |
| **Viking** | 102 | 125 KHz | Nedap | 動物追蹤 |

### 3. **資料存儲格式對比**

```javascript
// Mifare Classic 1K 卡片資料格式
{
  uid: Buffer (4 字節),      // 例: 04 0d c4 42
  atqa: Buffer (2 字節),     // 例: 04 00
  sak: Buffer (1 字節),      // 例: 08
  ats: Buffer (可變長度),    // 密鑰資訊
  body: Buffer (1024 字節),  // 完整的 64 Block 資料
  
  // 分塊訪問
  block0: {                  // UID 块
    uid: Buffer (4 字節),
    bcc: Number,
    sak_at_block0: Number
  },
  block1_63: [               // 資料塗
    { keyType: 'A', data: Buffer (16) },
    { keyType: 'A', data: Buffer (16) },
    ...
  ],
  trailerBlocks: [           // 密鑰塗 (4, 8, 12 ...)
    {
      keyA: Buffer (6),
      accessControl: Buffer (4),
      keyB: Buffer (6)
    }
  ]
}

// NTAG 卡片資料格式
{
  uid: Buffer (7 字節),
  type: 'NTAG213',
  pages: Array<Buffer (4 字節)>,  // 總共 64 字節 / 4 = 16 頁
  userData: Buffer (180 字節),    // 頁 4-45
  cc: Buffer,                     // 相容容器 (頁 3)
  lock: Buffer,                   // 鎖定位元 (頁 2)
  otp: Buffer                     // 一次性編程區 (頁 0)
}

// EM410X 卡片資料格式
{
  type: 'EM410X',
  frequency: 125000,  // Hz
  id: String (10 位十六進制),  // 例: "0123456789"
  facilityCode: Number,
  cardNumber: Number,
  parity: Number
}
```

---

## 🔐 命令系統架構

### 1. **命令分類體系**

```typescript
enum Cmd {
  // 設備管理 (1000-1038)
  GET_APP_VERSION = 1000,        // 取得應用程式版本
  CHANGE_DEVICE_MODE = 1001,     // 切換設備模式 (TAG/READER)
  GET_DEVICE_CHIP_ID = 1011,     // 取得晶片 ID
  
  // HF 14A 讀卡機 (2000-2010)
  HF14A_SCAN = 2000,             // 掃描 HF 卡片
  MF1_DETECT_SUPPORT = 2001,     // 偵測 Mifare 支援
  MF1_STATIC_NESTED_ACQUIRE = 2003,
  MF1_DARKSIDE_ACQUIRE = 2004,
  MF1_NESTED_ACQUIRE = 2006,
  MF1_AUTH_ONE_KEY_BLOCK = 2007, // 密鑰驗證
  MF1_READ_ONE_BLOCK = 2008,     // 讀取一個塊
  MF1_WRITE_ONE_BLOCK = 2009,    // 寫入一個塊
  
  // LF 低頻讀卡機 (3000-3005)
  EM410X_SCAN = 3000,
  HIDPROX_SCAN = 3002,
  
  // 卡片模擬 (4000-4037)
  MF1_WRITE_EMU_BLOCK_DATA = 4000,
  MF1_READ_EMU_BLOCK_DATA = 4008,
  HF14A_SET_ANTI_COLL_DATA = 4001,
  
  // 卡片設定 (5000+)
  EM410X_SET_EMU_ID = 5000,
  HIDPROX_SET_EMU_ID = 5002,
}
```

### 2. **通信協議栈**

```
┌─────────────────────────────────────────┐
│ 應用层：SDK 命令接口                    │
│ async cmdHf14aScan()                    │
│ async cmdMf1ReadBlock()                 │
└──────────────┬──────────────────────────┘
               ↓
┌─────────────────────────────────────────┐
│ 協議层：帧构建与解析                    │
│ FrameFormat: [SOF][CMD][STATUS][LEN]... │
│ LRC 校验                                │
└──────────────┬──────────────────────────┘
               ↓
┌─────────────────────────────────────────┐
│ 传输层：适配器                          │
│ SerialPortAdapter                       │
│ WebbleAdapter                           │
│ WebserialAdapter                        │
└──────────────┬──────────────────────────┘
               ↓
┌─────────────────────────────────────────┐
│ 硬體层：設備 USB/BLE                    │
│ VID: 0x6868, PID: 0x8686               │
└─────────────────────────────────────────┘
```

### 3. **帧结构详解**

```
位元組布局：
0-1:    SOF (0x11EF)
2-3:    CMD (命令 ID，大端序)
4-5:    STATUS (状态码，大端序)
6-7:    LEN (資料长度，大端序)
8:      HeaderLRC (头部校验)
9-*:    DATA (可变长度資料)
*+1:    DataLRC (資料校验)

示例（掃描卡片）：
11 EF           // SOF
07 D0           // CMD = 2000 (HF14A_SCAN)
00 00           // STATUS = 0
00 10           // LEN = 16
XX              // HeaderLRC
[16 bytes]      // UID + ATQA + SAK + ATS
XX              // DataLRC
```

### 4. **LRC 校验算法**

```javascript
function calculateLrc(bytes: Buffer): number {
  let xorSum = 0;
  for (const byte of bytes) {
    xorSum ^= byte;
  }
  return (0x100 - xorSum) & 0xff;
}

// 头部校验：CMD + STATUS + LEN
// 資料校验：DATA
```

---

## 💾 資料存儲与資料库集成方案

### 1. **卡片資訊的标准化存儲格式**

```typescript
interface RFIDCardRecord {
  // 基础資訊
  id: string;                  // 資料库 ID
  scanedAt: Date;              // 掃描时间戳
  
  // 卡片身份資訊
  cardIdentity: {
    uid: string;               // UID (十六进制)
    atqa: string;              // 应答
    sak: string;               // 选择应答
    type: TagType;             // 卡片类型枚举
    typeName: string;          // 卡片类型名称
    manufacturerName?: string; // 制造商名称
  };
  
  // 卡片資料
  cardData: {
    fullDump: string;          // 完整卡片資料 (十六进制)
    size: number;              // 位元組数
    blocks: Array<{
      index: number;           // 块号
      data: string;            // 块資料 (十六进制)
      isKeyBlock: boolean;      // 是否为密鑰块
      keyA?: string;           // 密鑰 A (如果是密鑰块)
      keyB?: string;           // 密鑰 B (如果是密鑰块)
      accessControl?: object;  // 訪問控制資訊
    }>;
  };
  
  // Mifare 特定資訊
  mifare?: {
    prngType: Mf1PrngType;     // PRNG 类型 (WEAK/STRONG)
    isSupported: boolean;      // 是否支援 Mifare 操作
    crackedKeys?: Array<{      // 已破解的密鑰
      sector: number;
      keyA?: string;
      keyB?: string;
      method: 'darkside' | 'nested' | 'hardnested';
    }>;
  };
  
  // 标签和分类
  tags: string[];             // 标签（如：门禁、员工卡）
  location?: string;          // 掃描位置
  notes?: string;             // 备注
  
  // 關聯关系
  owner?: string;             // 卡片所有者
  organization?: string;      // 组织
  department?: string;        // 部门
}
```

### 2. **按卡片类型的資料结构差异**

```typescript
// Mifare Classic 特有字段
{
  ...baseRecord,
  mifare: {
    sectors: [
      {
        id: 0,
        blockA: { ... },      // Block 0
        blockB: { ... },      // Block 1
        blockC: { ... },      // Block 2
        trailer: {            // Block 3 (密鑰块)
          keyA: "FFFFFFFFFFFF",
          ac: [0xFF, 0x07, 0x80, 0x69],
          keyB: "FFFFFFFFFFFF"
        }
      },
      ...
    ]
  }
}

// NTAG 特有字段
{
  ...baseRecord,
  ntag: {
    pages: [
      { index: 0, data: "...", type: "serial" },
      { index: 1, data: "...", type: "serial" },
      { index: 2, data: "...", type: "lock" },
      { index: 3, data: "...", type: "cc" },
      { index: 4-45, data: "...", type: "user" },
    ],
    cc: { nddefMessage: true, ... },
    lock: { page3: true, ... }
  }
}

// EM410X 特有字段
{
  ...baseRecord,
  em410x: {
    frequency: 125000,
    id: "0123456789",
    facilityCode: 123,
    cardNumber: 45678,
    Manchester: "encoded_data"
  }
}
```

### 3. **推薦的資料库表设计**

```sql
-- 主卡片表
CREATE TABLE rfid_cards (
  id UUID PRIMARY KEY,
  uid VARCHAR(20) UNIQUE NOT NULL,
  card_type VARCHAR(50) NOT NULL,
  atqa VARCHAR(10),
  sak VARCHAR(10),
  full_data LONGBLOB,
  size INT,
  scanned_at TIMESTAMP,
  created_at TIMESTAMP,
  updated_at TIMESTAMP,
  INDEX idx_uid (uid),
  INDEX idx_type (card_type)
);

-- 卡片块資料表
CREATE TABLE rfid_card_blocks (
  id UUID PRIMARY KEY,
  card_id UUID NOT NULL,
  block_index INT NOT NULL,
  block_data VARCHAR(32),
  key_a VARCHAR(12),
  key_b VARCHAR(12),
  access_control VARCHAR(20),
  is_key_block BOOLEAN,
  FOREIGN KEY (card_id) REFERENCES rfid_cards(id),
  INDEX idx_card_id (card_id),
  INDEX idx_block_index (card_id, block_index)
);

-- 已破解的密鑰表
CREATE TABLE cracked_keys (
  id UUID PRIMARY KEY,
  card_id UUID NOT NULL,
  sector INT,
  key_type ENUM('A', 'B'),
  key_value VARCHAR(12),
  crack_method VARCHAR(50),
  confidence FLOAT,
  cracked_at TIMESTAMP,
  FOREIGN KEY (card_id) REFERENCES rfid_cards(id),
  INDEX idx_card_id (card_id)
);

-- 掃描历史表
CREATE TABLE scan_history (
  id UUID PRIMARY KEY,
  card_id UUID NOT NULL,
  location VARCHAR(100),
  timestamp TIMESTAMP,
  notes TEXT,
  operator VARCHAR(100),
  FOREIGN KEY (card_id) REFERENCES rfid_cards(id),
  INDEX idx_card_id (card_id),
  INDEX idx_timestamp (timestamp)
);
```

### 4. **从設備讀取到資料库的完整流程**

```javascript
// 完整的資料採集和存儲流程

async function captureAndStoreRFIDCard() {
  // 第一步：掃描卡片
  const antiColls = await ultra.cmdHf14aScan();
  const antiColl = antiColls[0];
  
  // 第二步：獲取详细資訊
  const hf14aInfo = await ultra.hf14aInfo();
  const cardInfo = hf14aInfo[0];
  
  // 第三步：規範化資料
  const cardRecord: RFIDCardRecord = {
    id: generateUUID(),
    scanedAt: new Date(),
    cardIdentity: {
      uid: antiColl.uid.toString('hex'),
      atqa: antiColl.atqa.toString('hex'),
      sak: antiColl.sak.toString('hex'),
      type: 1001, // TagType.MIFARE_1024
      typeName: 'MIFARE Classic 1K',
      manufacturerName: 'NXP'
    },
    cardData: {
      fullDump: '', // 后续讀取
      size: 1024,
      blocks: []
    },
    mifare: {
      prngType: cardInfo.prngType,
      isSupported: await ultra.cmdMf1IsSupport()
    },
    tags: [],
    notes: '通过批量讀取獲取'
  };
  
  // 第四步：如果是 Mifare，尝试讀取完整資料
  if (cardRecord.mifare?.isSupported) {
    const knownKey = Buffer.from('FFFFFFFFFFFF', 'hex');
    
    for (let block = 0; block < 64; block++) {
      try {
        const blockData = await ultra.cmdMf1ReadBlock({
          block,
          keyType: Mf1KeyType.KEY_A,
          key: knownKey
        });
        
        cardRecord.cardData.blocks.push({
          index: block,
          data: blockData.toString('hex'),
          isKeyBlock: block % 4 === 3,
          ...(block % 4 === 3 && {
            keyA: blockData.subarray(0, 6).toString('hex'),
            accessControl: blockData.subarray(6, 10),
            keyB: blockData.subarray(10, 16).toString('hex')
          })
        });
      } catch (err) {
        console.log(`Block ${block} read failed: ${err.message}`);
      }
    }
    
    cardRecord.cardData.fullDump = cardRecord.cardData.blocks
      .map(b => b.data)
      .join('');
  }
  
  // 第五步：存儲到資料库
  await database.transaction(async (tx) => {
    // 保存卡片记录
    await tx.insertCard({
      id: cardRecord.id,
      uid: cardRecord.cardIdentity.uid,
      card_type: cardRecord.cardIdentity.typeName,
      full_data: cardRecord.cardData.fullDump,
      size: cardRecord.cardData.size,
      scanned_at: cardRecord.scanedAt
    });
    
    // 保存块資料
    for (const block of cardRecord.cardData.blocks) {
      await tx.insertBlock({
        card_id: cardRecord.id,
        block_index: block.index,
        block_data: block.data,
        is_key_block: block.isKeyBlock,
        key_a: block.keyA,
        key_b: block.keyB
      });
    }
    
    // 保存掃描历史
    await tx.insertScanHistory({
      card_id: cardRecord.id,
      timestamp: new Date(),
      location: 'Default Location',
      operator: 'System'
    });
  });
  
  return cardRecord;
}
```

---

## 🔗 各个格式的相互转换

### 1. **Buffer ↔ Hex String**

```javascript
// Buffer 转 Hex
const uid = antiColl.uid;
const uidHex = uid.toString('hex');  // '04 0d c4 42'

// Hex 转 Buffer
const keyBuffer = Buffer.from('FFFFFFFFFFFF', 'hex');
```

### 2. **Block Data ↔ 结构化对象**

```javascript
// 讀取块資料后的解析
const block = await ultra.cmdMf1ReadBlock({
  block: 0,
  keyType: Mf1KeyType.KEY_A,
  key: Buffer.from('FFFFFFFFFFFF', 'hex')
});

// 解析为结构化对象
if (block.length === 16) {
  const parsed = {
    uid: block.subarray(0, 4).toString('hex'),
    bcc: block[4],
    sak: block[5],
    atqa: block.subarray(6, 8).toString('hex'),
    reserved: block.subarray(8, 16)
  };
}
```

### 3. **Full Dump ↔ Sector 视图**

```javascript
// 从完整 dump 提取某个 sector
function extractSector(fullDump: Buffer, sectorNum: number) {
  const blockStart = sectorNum * 16; // 1K 卡片：4 块/sector
  const sectorData = fullDump.subarray(blockStart * 16, (blockStart + 4) * 16);
  
  return {
    block0: sectorData.subarray(0, 16),
    block1: sectorData.subarray(16, 32),
    block2: sectorData.subarray(32, 48),
    trailer: {
      keyA: sectorData.subarray(48, 54).toString('hex'),
      accessControl: sectorData.subarray(54, 58),
      keyB: sectorData.subarray(58, 64).toString('hex')
    }
  };
}
```

---

## 🎯 應用場景与相关方法

### 場景 1：门禁卡复制

```javascript
// 1. 掃描原卡片
const originalCards = await ultra.cmdHf14aScan();
const originalCard = originalCards[0];

// 2. 讀取卡片資料
const blocks = [];
for (let i = 0; i < 64; i++) {
  blocks[i] = await ultra.cmdMf1ReadBlock({
    block: i,
    keyType: Mf1KeyType.KEY_A,
    key: Buffer.from('FFFFFFFFFFFF', 'hex')
  });
}

// 3. 设置空白卡片的資料
await ultra.cmdSlotChangeTagType(Slot.SLOT_1, TagType.MIFARE_1024);
for (let i = 0; i < 64; i++) {
  if (i % 4 !== 3) { // 跳过密鑰块
    await ultra.cmdMf1EmuWriteBlock(i, blocks[i]);
  }
}

// 4. 保存设置
await ultra.cmdSlotSaveSettings();
```

### 場景 2：密鑰破解

```javascript
// Darkside 攻击
const acquired = await ultra.cmdMf1AcquireDarkside(
  0, // block
  Mf1KeyType.KEY_A,
  true // isFirst
);

if (acquired.status === DarksideStatus.OK) {
  const recoveredKey = await Crypto1.darkside(
    async (attempt) => {
      return await ultra.cmdMf1AcquireDarkside(
        0,
        Mf1KeyType.KEY_A,
        attempt === 0
      );
    },
    async (key) => {
      return await ultra.cmdMf1CheckBlockKey({
        block: 0,
        keyType: Mf1KeyType.KEY_A,
        key
      });
    }
  );
}
```

### 場景 3：批量卡片資訊採集

```javascript
async function scanAndRecordCards() {
  const cards = await ultra.cmdHf14aScan();
  const records = [];
  
  for (const antiColl of cards) {
    const info = { antiColl };
    
    // 獲取 Mifare 資訊
    if (await ultra.cmdMf1IsSupport()) {
      info.prngType = await ultra.cmdMf1TestPrngType();
    }
    
    // 保存到資料库
    await db.cards.insert({
      uid: antiColl.uid.toString('hex'),
      atqa: antiColl.atqa.toString('hex'),
      sak: antiColl.sak.toString('hex'),
      ats: antiColl.ats.toString('hex'),
      scannedAt: new Date(),
      prngType: info.prngType
    });
    
    records.push(info);
  }
  
  return records;
}
```

---

## 📈 系統流量和性能特性

| 操作 | 耗时 | 資料量 | 往返次数 |
|------|------|--------|---------|
| 掃描一张卡片 | ~200ms | ~20 位元組 | 1 |
| 讀取 1 个 Block | ~150ms | 16 位元組 | 1 |
| 讀取整张 1K 卡片 | ~10 秒 | 1024 位元組 | 64 |
| Darkside 攻击 | ~2-10 秒 | ~100 位元組 | 多次 |
| Nested 攻击 | ~5-20 秒 | ~200 位元組 | 多次 |

---

## 🛠️ 推薦的集成方案

### 方案 1：Express + SQLite (轻量级)

```javascript
// 快速原型
app.post('/api/scan-card', async (req, res) => {
  const cards = await ultra.cmdHf14aScan();
  await db.cards.insertMany(cards.map(c => ({
    uid: c.uid.toString('hex'),
    scannedAt: new Date()
  })));
  res.json({ cards });
});
```

### 方案 2：Node.js + MongoDB (中等规模)

```javascript
// 复杂查询和关系
db.collection('cards').insertOne({
  uid: cardRecord.cardIdentity.uid,
  type: cardRecord.cardIdentity.type,
  blocks: cardRecord.cardData.blocks,
  metadata: {
    scannedAt: new Date(),
    tags: [],
    owner: null
  }
});
```

### 方案 3：微服務架構 (大规模)

```
[Web UI] → [API Gateway] → [Card Service] → [DB]
                              ↓
                         [Crypto Service]
                              ↓
                         [Cache Layer (Redis)]
```

---

## 🎓 總結

此项目提供了一个完整的 RFID 读卡→資料提取→資料規範化→資料库存儲的解决方案框架。通过理解資料流、格式转换和命令系統，可以轻松地：

1. ✅ **採集資料**：从 RFID 設備讀取卡片資訊
2. ✅ **規範化存儲**：按标准格式保存到資料库
3. ✅ **后期應用**：进行门禁管理、資料分析等
4. ✅ **跨格式支援**：处理多种卡片类型的差异

关键是理解**卡片資料→Buffer→Decoder→对象→DB**的转换链条。
