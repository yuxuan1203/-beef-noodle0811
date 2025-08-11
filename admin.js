const DEFAULT_APIS = [
  'http://localhost:3000/api/orders',
  'http://localhost:8000/api/orders',
  'http://localhost:5000/api/orders'
];

let currentApiUrl = localStorage.getItem('orderApiUrl') || '';
let retryCount = 0;
const maxRetries = 3;
let refreshInterval = null;

function updateLastUpdateTime() {
  const now = new Date();
  const timeString = now.toLocaleString('zh-TW', {
    timeZone: 'Asia/Taipei',
    hour12: false
  });
  const lastUpdateEl = document.getElementById('lastUpdate');
  if (lastUpdateEl) {
    lastUpdateEl.textContent = timeString;
  }
}

function updateApiUrl() {
  const input = document.getElementById('apiUrl');
  if (input) {
    const url = input.value.trim();
    if (url) {
      currentApiUrl = url;
      localStorage.setItem('orderApiUrl', url);
      retryCount = 0;
      loadOrders();
    } else {
      alert('請輸入有效的 API 網址');
    }
  }
}

function updateConnectionStatus(connected, message = '') {
  const statusDiv = document.getElementById('connectionStatus');
  if (statusDiv) {
    if (connected) {
      statusDiv.className = 'status connected';
      statusDiv.innerHTML = '🟢 已連線 - 正常接收訂單資料';
    } else {
      statusDiv.className = 'status disconnected';
      statusDiv.innerHTML = `🔴 連線失敗 - ${message}`;
    }
  }
}

async function autoDetectAPI() {
  updateConnectionStatus(false, '正在自動偵測 API...');
  for (const url of DEFAULT_APIS) {
    try {
      console.log(`嘗試連接: ${url}`);
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 5000);
      const testRes = await fetch(url, {
        method: 'GET',
        signal: controller.signal
      });
      clearTimeout(timeoutId);
      if (testRes.ok) {
        currentApiUrl = url;
        const input = document.getElementById('apiUrl');
        if (input) input.value = url;
        localStorage.setItem('orderApiUrl', url);
        console.log(`成功連接到: ${url}`);
        return true;
      }
    } catch (e) {
      console.log(`嘗試 ${url} 失敗:`, e.message);
    }
  }
  return false;
}

function showMockData() {
  const mockData = [
    {
      table_number: '3號桌',
      items: JSON.stringify([
        { item_name: '珍珠奶茶', quantity: 2, custom_options: '半糖去冰' },
        { item_name: '雞排', quantity: 1, custom_options: '不辣' }
      ]),
      created_at: new Date().toISOString().replace('T', ' ').substr(0, 19)
    },
    {
      table_number: '7號桌',
      items: JSON.stringify([
        { item_name: '紅茶拿鐵', quantity: 1, custom_options: '全糖熱飲' },
        { item_name: '薯條', quantity: 1, custom_options: null }
      ]),
      created_at: new Date(Date.now() - 300000).toISOString().replace('T', ' ').substr(0, 19)
    },
    {
      table_number: '12號桌',
      items: JSON.stringify([
        { item_name: '咖啡', quantity: 3, custom_options: '少糖' },
        { item_name: '蛋糕', quantity: 1, custom_options: '巧克力口味' }
      ]),
      created_at: new Date(Date.now() - 600000).toISOString().replace('T', ' ').substr(0, 19)
    }
  ];
  displayOrders(mockData, true);
}

function displayOrders(data, isMockData = false) {
  const tbody = document.querySelector("#orderTable tbody");
  if (!tbody) return;

  tbody.innerHTML = '';

  if (isMockData) {
    const tr = document.createElement("tr");
    tr.innerHTML = '<td colspan="3" class="mock-warning">⚠️ 以上為示範資料（API 未連線時顯示）</td>';
    tbody.appendChild(tr);
  }

  if (!data || data.length === 0) {
    const tr = document.createElement("tr");
    tr.innerHTML = '<td colspan="3" style="text-align:center; color: #6c757d;">目前無訂單</td>';
    tbody.appendChild(tr);
    return;
  }

  function convertToTaipeiTime(timeStr) {
    if (!timeStr) return '';
    try {
      const isoStr = timeStr.replace(' ', 'T');
      const date = new Date(isoStr);
      return date.toLocaleString('zh-TW', {
        timeZone: 'Asia/Taipei',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
      });
    } catch (e) {
      return timeStr;
    }
  }

  data.forEach(order => {
    let itemsDisplay = '';
    try {
      const items = JSON.parse(order.items);
      itemsDisplay = items.map(i => {
        const customOptions = i.custom_options ?  (${i.custom_options}) : '';
        return `${i.item_name} ×${i.quantity}${customOptions}`;
      }).join('<br>');
    } catch (e) {
      itemsDisplay = order.items || '無品項資料';
    }

    const tableNumber = order.table_number || '無桌號';
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td class="table-number">${tableNumber}</td>
      <td class="items">${itemsDisplay}</td>
      <td class="time-cell">${convertToTaipeiTime(order.created_at)}</td>
    `;
    tbody.appendChild(tr);
  });

  updateLastUpdateTime();
}

async function loadOrders() {
  try {
    if (!currentApiUrl) {
      const detected = await autoDetectAPI();
      if (!detected) {
        updateConnectionStatus(false, '無法自動偵測到 API，請手動設定 API 網址');
        showMockData();
        return;
      }
    }

    console.log(`正在連接 API: ${currentApiUrl}`);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);

    const res = await fetch(currentApiUrl, {
      method: 'GET',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal
    });

    clearTimeout(timeoutId);

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}: ${res.statusText}`);
    }

    const data = await res.json();
    console.log('成功載入訂單:', data);

    retryCount = 0;
    updateConnectionStatus(true);
    displayOrders(data, false);
  } catch (err) {
    console.error("❌ 無法載入訂單：", err);

    retryCount++;
    let errorMessage = err.message;

    if (err.name === 'AbortError') {
      errorMessage = '連線超時，請檢查網路或 API 狀態';
    } else if (err.message.includes('Failed to fetch')) {
      errorMessage = 'API 連線失敗，請確認網址是否正確及後端服務是否啟動';
    }

    updateConnectionStatus(false, `${errorMessage} (重試 ${retryCount}/${maxRetries})`);

    if (retryCount >= maxRetries) {
      console.log('已達最大重試次數，顯示示範資料');
      showMockData();
    }
  }
}

function reloadOrders() {
  retryCount = 0;
  const tbody = document.querySelector("#orderTable tbody");
  if (tbody) {
    tbody.innerHTML = '<tr><td colspan="3" class="loading">正在載入訂單資料...</td></tr>';
  }
  loadOrders();
}

document.addEventListener('DOMContentLoaded', function () {
  console.log('訂單管理系統正在初始化...');

  const input = document.getElementById('apiUrl');
  if (input && currentApiUrl) {
    input.value = currentApiUrl;
  }

  loadOrders();

  refreshInterval = setInterval(loadOrders, 10000);
});

window.addEventListener('beforeunload', function () {
  if (refreshInterval) {
    clearInterval(refreshInterval);
  }
});