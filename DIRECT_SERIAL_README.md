# ChameleonUltra 直接序列埠通信服務

本項目提供了一個 Node.js 實現的 ChameleonUltra 裝置直接序列埠通信服務，無需依賴官方複雜的框架。

## 功能

- ✅ 自動偵測 ChameleonUltra USB 裝置
- ✅ 建立序列埠連接
- ✅ 執行設備命令：
  - 獲取應用版本
  - 獲取 Git 版本
  - 獲取設備型號
  - 獲取晶片 ID
  - 切換設備模式（讀卡器/模擬卡）
  - 掃描 NFC/RFID 卡片

## 硬體要求

- ChameleonUltra 或 ChameleonNano 裝置
- USB 連接線
- macOS、Linux 或 Windows

## 安裝

```bash
npm install serialport
```

## 使用

運行測試程式：

```bash
node test-serial-direct.js
```

## 協議資訊

### 幀結構

```
[SOF:2bytes][CMD:2bytes][STATUS:2bytes][LEN:2bytes][HeaderLRC:1byte][DATA:variable][DataLRC:1byte]
```

- **SOF**（Frame Start）: 0x11EF
- **CMD**（Command ID）: 2 字節大端序
- **STATUS**（狀態）: 2 字節（通常為 0）
- **LEN**（資料長度）: 2 字節大端序
- **HeaderLRC**（頭部校驗）: 計算自 CMD 到 LEN 的最後一個字節
- **DATA**（資料）: 可變長度
- **DataLRC**（資料校驗）: 計算自 DATA

### 校驗計算

LRC（Longitudinal Redundancy Check）計算方式：

```javascript
lrc = (0x100 - sum) & 0xff;
// 其中 sum 是要校驗字節的 XOR
```

## 支援的命令

| 命令代碼      | 命令名稱           | 功能                    |
| ------------- | ------------------ | ----------------------- |
| 1000 (0x03E8) | GET_APP_VERSION    | 獲取應用版本            |
| 1001 (0x03E9) | CHANGE_DEVICE_MODE | 改變設備模式            |
| 1011 (0x03EB) | GET_DEVICE_CHIP_ID | 獲取晶片 ID             |
| 1017 (0x03F9) | GET_GIT_VERSION    | 獲取 Git 版本           |
| 1033 (0x0409) | GET_DEVICE_MODEL   | 獲取設備型號            |
| 2000 (0x07D0) | HF14A_SCAN         | 掃描 HF (13.56MHz) 卡片 |

## 範例輸出

```
🔍 掃描可用的序列埠...
✅ 找到 ChameleonUltra 設備: /dev/tty.usbmodem0000000000001
📊 設備信息:
   製造商: Proxgrind
   序列號: 000000000000

🔌 初始化通信服務...
✅ 序列埠已連接

📋 獲取設備信息...
📱 應用版本: 2.0
📝 Git 版本: v2.0.0-246-gcf00761
🎯 設備型號: ChameleonUltra
🔧 晶片 ID: 0C54BAD1B0BE6CB3

🎯 掃描卡片...
✅ 已切換到模式: 讀卡器
📭 未掃描到卡片

✅ 完成
```

## API 參考

### ChameleonService 類

#### 建構子

```javascript
const service = new ChameleonService(portPath, baudRate);
```

- `portPath`: 序列埠路徑（如 `/dev/tty.usbmodem0000000000001`）
- `baudRate`: 波特率（預設 115200）

#### 方法

- `connect()` - 連接設備
- `disconnect()` - 斷開連接
- `getAppVersion()` - 返回應用版本字符串
- `getGitVersion()` - 返回 Git 版本字符串
- `getDeviceModel()` - 返回設備型號名稱
- `getDeviceChipId()` - 返回晶片 ID（十六進制字符串）
- `changeDeviceMode(mode)` - 改變模式（0=TAG/模擬卡，1=READER/讀卡器）
- `scanCards()` - 掃描 RFID 卡片，返回卡片數組

## 故障排除

### 無法找到設備

1. 確認設備已通過 USB 連接
2. 檢查 `lsusb` 或系統設備管理器中是否顯示 Proxgrind 裝置
3. 可能需要驅動程式支援

### 超時錯誤

1. 設備可能未正確初始化，嘗試重新連接
2. 增加 `sendCommand()` 中的超時時間

### 數據解析錯誤

1. 檢查設備韌體版本是否最新
2. 驗证協議文檔是否與實際設備匹配

## 許可證

請參考原始 chameleon-ultra.js 項目的許可證
