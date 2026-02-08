const { SerialPort } = require("serialport");
const { EventEmitter } = require("events");

class ChameleonService extends EventEmitter {
  constructor(portPath, baudRate = 115200) {
    super();
    this.portPath = portPath;
    this.baudRate = baudRate;
    this.serialPort = null;
    this.isConnected = false;
    this.responseBuffer = Buffer.alloc(0);
    this.frameDelimiter = Buffer.from([0x00]);
    this.START_OF_FRAME = Buffer.from([0x11, 0xef]);
  }

  // 計算 LRC 校驗
  #bufLrc(buf) {
    let sum = 0;
    for (const u8 of buf) sum += u8;
    return (0x100 - sum) & 0xff;
  }

  // 編碼命令幀
  #encodeFrame(cmd, data = Buffer.alloc(0)) {
    const cmdBuf = Buffer.allocUnsafe(2);
    cmdBuf.writeUInt16BE(cmd, 0);

    const statusBuf = Buffer.alloc(2); // status = 0
    const lenBuf = Buffer.allocUnsafe(2);
    lenBuf.writeUInt16BE(data.length, 0);

    // 構建幀: [SOF:2bytes][CMD:2bytes][STATUS:2bytes][LEN:2bytes][PADDING:1byte][DATA:variable][PADDING:1byte]
    const headerPart = Buffer.concat([
      this.START_OF_FRAME,
      cmdBuf,
      statusBuf,
      lenBuf,
    ]);
    const headerWithPadding = Buffer.concat([headerPart, Buffer.alloc(1)]);

    // 計算 header lrc
    const headerLrc = this.#bufLrc(headerWithPadding.subarray(2, 8));
    headerWithPadding[8] = headerLrc;

    // 構建完整幀
    const fullFrame = Buffer.concat([headerWithPadding, data, Buffer.alloc(1)]);

    // 計算 data lrc
    const dataLrc = this.#bufLrc(fullFrame.subarray(9, -1));
    fullFrame[fullFrame.length - 1] = dataLrc;

    return fullFrame;
  }

  async connect() {
    return new Promise((resolve, reject) => {
      this.serialPort = new SerialPort({
        path: this.portPath,
        baudRate: this.baudRate,
        autoOpen: false,
      });

      this.serialPort.on("data", (data) => this.handleData(data));
      this.serialPort.on("error", (err) => {
        this.isConnected = false;
        this.emit("error", err);
      });
      this.serialPort.on("close", () => {
        this.isConnected = false;
        this.emit("close");
      });

      this.serialPort.open((err) => {
        if (err) {
          reject(err);
        } else {
          this.isConnected = true;
          console.log("✅ 序列埠已連接");
          resolve();
        }
      });
    });
  }

  handleData(data) {
    this.responseBuffer = Buffer.concat([this.responseBuffer, data]);

    // 尋找完整的幀 (開始于 START_OF_FRAME = 0x11EF)
    let offset = 0;
    while (offset < this.responseBuffer.length) {
      // 尋找 SOF
      const sofIdx = this.responseBuffer.indexOf(0x11, offset);
      if (sofIdx === -1 || sofIdx + 1 >= this.responseBuffer.length) break;

      if (
        this.responseBuffer[sofIdx] === 0x11 &&
        this.responseBuffer[sofIdx + 1] === 0xef
      ) {
        // 找到 SOF，檢查是否有完整的幀頭
        if (sofIdx + 9 > this.responseBuffer.length) break; // 不足以讀取幀頭

        const lenBytes = this.responseBuffer.readUInt16BE(sofIdx + 6);
        const frameLen = sofIdx + 9 + lenBytes + 1; // SOF + CMD + STATUS + LEN + HEADERL RC + DATA + DATALRC

        if (frameLen > this.responseBuffer.length) break; // 幀不完整

        // 提取完整幀
        const frame = this.responseBuffer.slice(sofIdx, frameLen);
        this.responseBuffer = this.responseBuffer.slice(frameLen);

        this.emit("frame", frame);
        offset = 0; // 從頭開始搜索
      } else {
        offset = sofIdx + 1;
      }
    }
  }

  // 發送原始命令
  sendCommand(cmdNum, data = Buffer.alloc(0), timeoutMs = 3000) {
    return new Promise((resolve, reject) => {
      const frame = this.#encodeFrame(cmdNum, data);

      this.serialPort.write(frame, (err) => {
        if (err) {
          reject(err);
        } else {
          console.log(
            `📤 發送命令: ${cmdNum.toString(16).padStart(4, "0")} (${frame.toString("hex")})`,
          );

          // 等待回應（超時可配置，掃描命令用更長超時）
          const timeout = setTimeout(() => {
            this.removeAllListeners("frame");
            reject(new Error(`命令超時 (${timeoutMs}ms)`));
          }, timeoutMs);

          this.once("frame", (frame) => {
            clearTimeout(timeout);
            console.log(`📨 接收回應: ${frame.toString("hex")}`);
            resolve(frame);
          });
        }
      });
    });
  }

  // 將 number 轉成 2 字節 buffer (big-endian)
  #numberToBuffer(num) {
    const buf = Buffer.alloc(2);
    buf.writeUInt16BE(num, 0);
    return buf;
  }

  // 獲取狀態碼的描述
  #getStatusDescription(code) {
    const statusMap = {
      0x00: "HF_TAG_OK (成功)",
      0x01: "HF_TAG_NOT_FOUND (找不到卡片)",
      0x02: "HF_ERR_STAT (卡片狀態異常)",
      0x03: "HF_ERR_CRC (卡片通信驗證異常)",
      0x04: "HF_COLLISION (卡片衝突)",
      0x05: "HF_ERR_BCC (卡片 BCC 錯誤)",
      0x06: "MF_ERR_AUTH (卡片驗證失敗)",
      0x07: "HF_ERR_PARITY (卡片奇偶性錯誤)",
      0x08: "HF_ERR_ATS (ATS 錯誤)",
      0x60: "PAR_ERR (參數錯誤)",
      0x66: "DEVICE_MODE_ERROR (設備模式錯誤)",
      0x67: "INVALID_CMD (無效命令)",
      0x68: "DEVICE_SUCCESS (設備成功)",
      0x69: "NOT_IMPLEMENTED (未實現)",
    };
    return statusMap[code] || `Unknown (0x${code.toString(16)})`;
  }

  // 獲取應用版本 (命令: Cmd.GET_APP_VERSION = 1000)
  async getAppVersion() {
    try {
      const response = await this.sendCommand(1000);
      // 幀結構: [SOF:2][CMD:2][STATUS:2][LEN:2][HeaderLRC:1][Data:variable][DataLRC:1]
      // 數據從 offset 9 開始
      if (response.length >= 11) {
        const dataLen = response.readUInt16BE(6);
        if (dataLen >= 2) {
          const major = response[9];
          const minor = response[10];
          return `${major}.${minor}`;
        }
      }
      return "Unknown";
    } catch (err) {
      console.error("❌ 獲取版本失敗:", err.message);
      throw err;
    }
  }

  // 獲取 Git 版本 (命令: Cmd.GET_GIT_VERSION = 1017)
  async getGitVersion() {
    try {
      const response = await this.sendCommand(1017);
      // 幀結構: [SOF:2][CMD:2][STATUS:2][LEN:2][HeaderLRC:1][Data:variable][DataLRC:1]
      if (response.length >= 10) {
        const dataLen = response.readUInt16BE(6);
        const data = response.slice(9, 9 + dataLen);
        let str = data.toString("utf8").trim();
        // 移除所有不可見字符和尾部的垃圾數據
        str = str.replace(/\0/g, "").replace(/[^\x20-\x7E]/g, "");
        return str;
      }
      return "Unknown";
    } catch (err) {
      console.error("❌ 獲取 Git 版本失敗:", err.message);
      throw err;
    }
  }

  // 獲取設備型號 (命令: Cmd.GET_DEVICE_MODEL = 1033)
  async getDeviceModel() {
    try {
      const response = await this.sendCommand(1033);
      if (response.length >= 11) {
        const modelId = response.readUInt16BE(9);
        const models = {
          0: "ChameleonUltra",
          1: "ChameleonNano",
        };
        return models[modelId] || `Unknown (${modelId})`;
      }
      return "Unknown";
    } catch (err) {
      console.error("❌ 獲取設備型號失敗:", err.message);
      throw err;
    }
  }

  // 獲取設備資訊（晶片 ID）(命令: Cmd.GET_DEVICE_CHIP_ID = 1011)
  async getDeviceChipId() {
    try {
      const response = await this.sendCommand(1011);
      // 幀結構: [SOF:2][CMD:2][STATUS:2][LEN:2][HeaderLRC:1][Data:variable][DataLRC:1]
      // 數據從 offset 9 開始
      if (response.length >= 10) {
        const dataLen = response.readUInt16BE(6);
        // LEN 字段表示數據的實際長度，我們直接使用它
        const data = response.slice(9, 9 + dataLen);
        return data.toString("hex").toUpperCase();
      }
      return "Unknown";
    } catch (err) {
      console.error("❌ 獲取晶片 ID 失敗:", err.message);
      throw err;
    }
  }

  // 改變設備模式 (命令: Cmd.CHANGE_DEVICE_MODE = 1001)
  // mode: 0 = 讀卡器模式, 1 = 模擬卡模式
  async changeDeviceMode(mode) {
    try {
      const data = Buffer.from([mode]);
      const response = await this.sendCommand(1001, data);

      // 檢查狀態碼
      const statusCode = response.readUInt16BE(4);
      const modeStr = mode === 0 ? "讀卡器" : "模擬卡";
      console.log(
        `      狀態碼: 0x${statusCode.toString(16).padStart(4, "0")} (${this.#getStatusDescription(statusCode)})`,
      );

      if (statusCode !== 0x68 && statusCode !== 0x00) {
        throw new Error(
          `設備模式切換失敗: ${this.#getStatusDescription(statusCode)}`,
        );
      }

      // 添加延遲讓設備應用新模式
      await new Promise((r) => setTimeout(r, 1000));

      return modeStr;
    } catch (err) {
      console.error("❌ 改變設備模式失敗:", err.message);
      throw err;
    }
  }

  // 獲取設備當前模式 (命令: Cmd.GET_DEVICE_MODE = 1002)
  async getDeviceMode() {
    try {
      const response = await this.sendCommand(1002);
      if (response.length >= 11) {
        const mode = response[9];
        const modeNames = { 0: "讀卡器", 1: "模擬卡" };
        return modeNames[mode] || `Unknown (${mode})`;
      }
      return "Unknown";
    } catch (err) {
      console.error("❌ 獲取設備模式失敗:", err.message);
      throw err;
    }
  }

  // HF14A 掃描卡片單次 (命令: Cmd.HF14A_SCAN = 2000)
  // 返回在一次掃描中找到的所有卡片
  async scanCardsOnce() {
    try {
      // 掃描命令需要更長的超時時間（可能需要 1-2 秒來檢測卡片）
      const response = await this.sendCommand(2000, Buffer.alloc(0), 5000);

      console.log(`      收到回應幀長: ${response.length} bytes`);
      console.log(`      幀數據: ${response.toString("hex")}`);

      // 檢查狀態碼
      const statusCode = response.readUInt16BE(4);
      console.log(
        `      狀態碼: 0x${statusCode.toString(16).padStart(4, "0")} (${this.#getStatusDescription(statusCode)})`,
      );

      // 提取數據部分（跳過幀頭）
      if (response.length < 10) {
        console.log(`      幀太短，無效回應`);
        return [];
      }

      const dataLen = response.readUInt16BE(6);
      console.log(`      數據長度字段: ${dataLen} bytes`);

      if (dataLen === 0) {
        console.log(`      ℹ️ 沒有卡片數據 (可能是沒有卡片放在設備上)`);
        return [];
      }

      const data = response.slice(9, 9 + dataLen);
      console.log(`      提取的卡片數據: ${data.toString("hex")}`);

      if (data.length < 1) {
        console.log(`      卡片數據為空`);
        return [];
      }

      const cards = [];
      let offset = 0;

      while (offset < data.length) {
        if (offset >= data.length) break;
        const uidLen = data[offset];
        console.log(`      [卡片 ${cards.length + 1}] UID 長度: ${uidLen}`);

        if (uidLen === 0 || uidLen > 10) {
          console.log(`      UID 長度無效，跳過`);
          break;
        }
        offset++;

        if (offset + uidLen > data.length) {
          console.log(`      缺少 UID 數據`);
          break;
        }

        const uid = data.slice(offset, offset + uidLen);
        console.log(`      UID: ${uid.toString("hex").toUpperCase()}`);
        offset += uidLen;

        if (offset + 3 > data.length) {
          console.log(`      缺少 ATQA/SAK 數據`);
          break;
        }
        const atqa = data.slice(offset, offset + 2);
        offset += 2;

        const sak = data[offset];
        offset++;

        if (offset > data.length) break;
        const atsLen = data[offset] || 0;
        offset++;

        const ats =
          atsLen > 0 && offset + atsLen <= data.length
            ? data.slice(offset, offset + atsLen)
            : Buffer.alloc(0);
        offset += atsLen;

        cards.push({
          uid: uid.toString("hex").toUpperCase(),
          atqa: atqa.toString("hex").toUpperCase(),
          sak: sak.toString(16).padStart(2, "0").toUpperCase(),
          ats: ats.toString("hex").toUpperCase(),
        });
      }

      return cards;
    } catch (err) {
      console.error("❌ 掃描卡片失敗:", err.message);
      throw err;
    }
  }

  // 持續掃描卡片（像網頁版本一樣）
  async continuousScan(durationMs = 10000, intervalMs = 100) {
    const detectedCards = new Set();
    const uniqueCards = [];
    const startTime = Date.now();
    let scanCount = 0;

    console.log(
      `\n🔄 開始持續掃描 (${durationMs}ms，每 ${intervalMs}ms 掃描一次)...`,
    );

    while (Date.now() - startTime < durationMs) {
      try {
        scanCount++;
        if (scanCount % 10 === 1)
          console.log(`   掃描中... (嘗試 #${scanCount})`);

        const cards = await this.scanCardsOnce();

        for (const card of cards) {
          const cardKey = `${card.uid}-${card.atqa}-${card.sak}-${card.ats}`;
          if (!detectedCards.has(cardKey)) {
            detectedCards.add(cardKey);
            uniqueCards.push(card);
            console.log(`   ✅ 檢測到新卡片: ${card.uid}`);
          }
        }

        await new Promise((r) => setTimeout(r, intervalMs));
      } catch (err) {
        console.warn(`   ⚠️ 掃描異常: ${err.message}`);
        await new Promise((r) => setTimeout(r, intervalMs));
      }
    }

    const elapsed = Date.now() - startTime;
    console.log(`\n✅ 掃描完成 (${elapsed}ms, ${scanCount} 次嘗試)`);
    console.log(`📊 檢測到 ${uniqueCards.length} 張卡片`);

    return uniqueCards;
  }

  async disconnect() {
    return new Promise((resolve) => {
      if (this.serialPort && this.isConnected) {
        this.serialPort.close(() => {
          this.isConnected = false;
          console.log("✅ 序列埠已關閉");
          resolve();
        });
      } else {
        resolve();
      }
    });
  }
}

async function main() {
  try {
    console.log("🔍 掃描可用的序列埠...");
    const ports = await SerialPort.list();
    console.log("找到的序列埠:");
    ports.forEach((port) => {
      console.log(
        `  - ${port.path} (VendorID: ${port.vendorId}, ProductID: ${port.productId})`,
      );
    });

    const chameleonPort = ports.find(
      (p) => p.vendorId === "6868" && p.productId === "8686",
    );
    if (!chameleonPort) {
      throw new Error("找不到 ChameleonUltra 設備");
    }

    console.log(`\n✅ 找到 ChameleonUltra 設備: ${chameleonPort.path}`);
    console.log(`📊 設備信息:`);
    console.log(`   製造商: ${chameleonPort.manufacturer}`);
    console.log(`   序列號: ${chameleonPort.serialNumber}`);

    // 創建服務實例
    console.log("\n🔌 初始化通信服務...");
    const service = new ChameleonService(chameleonPort.path);

    // 連接
    await service.connect();

    // 獲取設備信息
    console.log("\n📋 獲取設備信息...");
    try {
      const appVersion = await service.getAppVersion();
      console.log(`📱 應用版本: ${appVersion}`);
    } catch (err) {
      console.warn(`⚠️  無法獲取應用版本: ${err.message}`);
    }

    try {
      const gitVersion = await service.getGitVersion();
      console.log(`📝 Git 版本: ${gitVersion}`);
    } catch (err) {
      console.warn(`⚠️  無法獲取 Git 版本: ${err.message}`);
    }

    try {
      const model = await service.getDeviceModel();
      console.log(`🎯 設備型號: ${model}`);
    } catch (err) {
      console.warn(`⚠️  無法獲取設備型號: ${err.message}`);
    }

    try {
      const chipId = await service.getDeviceChipId();
      console.log(`🔧 晶片 ID: ${chipId}`);
    } catch (err) {
      console.warn(`⚠️  無法獲取晶片 ID: ${err.message}`);
    }

    // 改變到讀卡器模式並掃描卡片
    console.log("\n🎯 掃描卡片...");
    try {
      // 切換到讀卡器模式 (1 = READER，0 = TAG)
      const mode = await service.changeDeviceMode(1);
      console.log(`✅ 已切換到模式: ${mode}`);

      // 驗證當前模式
      const currentMode = await service.getDeviceMode();
      console.log(`📍 確認當前模式: ${currentMode}`);

      // 使用持續掃描（像網頁版本一樣）
      // 掃描 10 秒，每 100ms 掃描一次
      const cards = await service.continuousScan(10000, 100);

      if (cards.length === 0) {
        console.log("📭 未掃描到卡片");
      } else {
        console.log(`\n🎉 掃描到 ${cards.length} 張卡片:`);
        cards.forEach((card, idx) => {
          console.log(`\n  卡片 ${idx + 1}:`);
          console.log(`    UID:  ${card.uid}`);
          console.log(`    ATQA: ${card.atqa}`);
          console.log(`    SAK:  ${card.sak}`);
          if (card.ats) console.log(`    ATS:  ${card.ats}`);
        });
      }
    } catch (err) {
      console.error(`⚠️  掃描卡片失敗: ${err.message}`);
    }

    // 斷開連接
    console.log("\n🔌 斷開連接...");
    await service.disconnect();
    console.log("\n✅ 完成");
  } catch (err) {
    console.error("❌ 錯誤:", err.message);
    process.exit(1);
  }
}

main();
