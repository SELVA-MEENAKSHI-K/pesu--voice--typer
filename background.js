chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
const panels = new Map(); // windowId -> port of the open side panel
chrome.runtime.onConnect.addListener(port => {
  port.onMessage.addListener(windowId => panels.set(windowId, port));
  port.onDisconnect.addListener(() => { for (const [id, p] of panels) if (p === port) panels.delete(id); });
});
chrome.commands.onCommand.addListener((command, tab) => {
  if (command === 'toggle-mic') chrome.runtime.sendMessage(command).catch(() => {}); // panel closed: nothing to do
  if (command === 'toggle-panel') {
    const port = panels.get(tab.windowId);
    if (port) port.postMessage('close');
    else chrome.sidePanel.open({ windowId: tab.windowId }); // must be called directly on the key press
  }
});
