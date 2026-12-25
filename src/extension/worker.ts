declare const chrome: {
  action: { onClicked: { addListener(cb: (tab: { id?: number }) => void): void } }
  runtime: { getURL(path: string): string }
  windows: { create(options: { url: string; type: 'popup'; width: number; height: number }): Promise<unknown> }
}

// A toolbar popup would lose the connection when the user returns to the site.
chrome.action.onClicked.addListener((tab) => {
  if (tab.id === undefined) return
  void chrome.windows.create({
    url: chrome.runtime.getURL('index.html') + '#' + tab.id,
    type: 'popup', width: 410, height: 600
  })
})
export {}
