const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  printReceipt: (receiptHtml) => ipcRenderer.send('print-receipt', receiptHtml),
  printReceiptSilent: (payload) => ipcRenderer.invoke('print-receipt-silent', payload),
  getPrinters: () => ipcRenderer.invoke('get-printers'),
  getServerPort: () => ipcRenderer.invoke('get-server-port'),
  checkDbConnection: () => ipcRenderer.invoke('check-db-connection'),
  saveFileDialog: (options) => ipcRenderer.invoke('save-file-dialog', options),
  isElectron: true,
});
