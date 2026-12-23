// Relays player commands from any tab to VK tabs.
chrome.runtime.onMessage.addListener((msg) => {
if (!msg || msg.type !== 'vmp-command') return;
chrome.tabs.query({ url: ['https://vk.com/*', 'https://vk.ru/*'] }, (tabs) => {
for (const t of tabs) {
chrome.tabs.sendMessage(t.id, msg).catch(() => {});
}
});
});
