'use strict';
const $ = id => document.getElementById(id);
const descriptions = {
  overview: $('shot').alt,
  assistant: 'Assistant with offline guidance, optional ChatGPT and Claude, and a choice to include totals',
  cashier: 'Cashier showing MYR 15.40 in change for a MYR 34.60 sale at a sample bakery',
  delivery: 'Delivery slip showing quantities with a Create invoice action',
  'import-export': 'CSV import, export, backup and restore tools in SJ Books Desktop'
};
$('screens').hidden = false;
for (const button of document.querySelectorAll('[data-shot]')) {
  button.addEventListener('click', () => {
    const key = button.dataset.shot;
    $('shot').src = 'assets/' + key + '.png';
    $('shot').alt = descriptions[key];
    for (const other of document.querySelectorAll('[data-shot]')) {
      other.setAttribute('aria-pressed', String(other === button));
    }
  });
}
const input = $('paid');
const money = n => 'MYR ' + n + '.00';
function preview() {
  $('amount').textContent = money(input.valueAsNumber);
  $('hint').textContent = 'Select Record payment to check your balance.';
}
input.addEventListener('input', preview);
$('record').addEventListener('click', () => {
  const n = input.valueAsNumber;
  if (!n) {
    $('hint').textContent = 'Choose a payment above zero. Try MYR 150.';
    return;
  }
  $('status').textContent = n === 350 ? 'Paid' : 'Part paid';
  $('due').textContent = money(350 - n);
  $('hint').textContent = n === 150
    ? 'Correct! MYR 200.00 remains due. The sale was recorded once.'
    : money(350 - n) + ' remains due. Reset to try MYR 150.';
  input.disabled = $('record').disabled = true;
  $('reset').focus({ preventScroll: true });
});
$('reset').addEventListener('click', () => {
  input.disabled = $('record').disabled = false;
  input.value = '0';
  $('amount').textContent = money(0);
  $('status').textContent = 'Open';
  $('due').textContent = money(350);
  $('hint').textContent = 'Move the slider to choose a payment.';
  input.focus({ preventScroll: true });
});
$('interactive').hidden = false;

$('share').hidden = false;
$('share').addEventListener('click', async () => {
  const address = document.querySelector('link[rel="canonical"]').href;
  try {
    await navigator.clipboard.writeText(address);
    $('shareStatus').textContent = 'Demo link copied.';
  } catch {
    $('shareStatus').textContent = 'Copy this address to share the demo • ' + address;
  }
});
