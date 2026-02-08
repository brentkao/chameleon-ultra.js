#!/bin/bash

# ChameleonUltra 直接序列埠通信 - 快速參考

# 運行完整測試
node test-serial-direct.js

# 查看 USB 裝置資訊（macOS）
system_profiler SPUSBDataType | grep -A 5 "Proxgrind"

# 列出所有序列埠（macOS）
ls /dev/tty.*

# 查看序列埠詳細信息（macOS）
ioreg -c IOSerialBSDClient -l -b

# 如果需要重新設置權限（某些系統）
sudo chown $USER /dev/tty.usbmodem*
sudo chmod 666 /dev/tty.usbmodem*

# 用 hexdump 監視序列埠通信（macOS）
# cat /dev/tty.usbmodem0000000000001 | xxd
