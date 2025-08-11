async function submitOrder() {
  const selectedItems = [];
  const checkboxes = document.querySelectorAll('input[type=checkbox]:checked');

  checkboxes.forEach(box => {
    const row = box.closest('tr');
    const itemName = row.querySelector('.item-name').textContent;
    const quantity = parseInt(row.querySelector('input[type=number]').value);
    const customOptions = row.querySelector('input[type=text]')?.value || '';
    const price = parseFloat(row.dataset.price);

    if (quantity > 0) {
      selectedItems.push({
        item_name: itemName,
        quantity,
        custom_options: customOptions,
        price
      });
    }
  });

  if (selectedItems.length === 0) {
    alert("請選擇至少一個品項");
    return;
  }

  const total_price = selectedItems.reduce((sum, item) => sum + item.price * item.quantity, 0);

  try {
    const res = await fetch('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: selectedItems, total_price })
    });

    const result = await res.json();
    if (res.ok) {
      alert("✅ 訂單送出成功！");
      window.location.reload();
    } else {
      alert("❌ 訂單失敗：" + result.message);
    }
  } catch (err) {
    console.error("❌ 發送訂單時錯誤：", err);
    alert("❌ 發送訂單時發生錯誤");
  }
}

document.querySelector('#submitBtn').addEventListener('click', submitOrder);