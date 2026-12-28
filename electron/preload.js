const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  printReceipt: (receiptHtml) => ipcRenderer.send('print-receipt', receiptHtml),
  printReceiptSilent: (payload) => ipcRenderer.invoke('print-receipt-silent', payload),
  printReceiptRaw: (payload) => ipcRenderer.invoke('print-receipt-raw', payload),
  printTestReceiptRaw: (payload) => ipcRenderer.invoke('print-test-receipt-raw', payload),
  getPrinters: () => ipcRenderer.invoke('get-printers'),
  getPhysicalPrinters: () => ipcRenderer.invoke('get-physical-printers'),
  getPrinterConfig: () => ipcRenderer.invoke('get-printer-config'),
  setPrinterConfig: (printerName) => ipcRenderer.invoke('set-printer-config', printerName),
  getServerPort: () => ipcRenderer.invoke('get-server-port'),
  checkDbConnection: () => ipcRenderer.invoke('check-db-connection'),
  saveFileDialog: (options) => ipcRenderer.invoke('save-file-dialog', options),
  isElectron: true,
});
