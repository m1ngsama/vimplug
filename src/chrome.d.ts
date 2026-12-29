declare namespace chrome {
  namespace storage {
    interface StorageArea {
      get(keys: string | string[]): Promise<Record<string, unknown>>
      set(items: Record<string, unknown>): Promise<void>
    }
    const local: StorageArea
    const session: StorageArea
    const onChanged: {
      addListener(
        cb: (changes: Record<string, { newValue?: unknown }>, area: string) => void,
      ): void
    }
  }

  namespace tabs {
    interface Tab {
      id?: number
      index: number
      windowId: number
      title?: string
      url?: string
      active: boolean
      incognito: boolean
      pinned?: boolean
      mutedInfo?: { muted: boolean }
    }
    function query(info: {
      windowId?: number
      currentWindow?: boolean
      active?: boolean
    }): Promise<Tab[]>
    function update(
      tabId: number,
      props: { active?: boolean; url?: string; muted?: boolean; pinned?: boolean },
    ): Promise<Tab | undefined>
    function create(props: {
      url?: string
      active?: boolean
      windowId?: number
      index?: number
    }): Promise<Tab>
    function remove(tabIds: number | number[]): Promise<void>
    function duplicate(tabId: number): Promise<Tab | undefined>
    function reload(tabId: number, props?: { bypassCache?: boolean }): Promise<void>
    const move: ((tabId: number, props: { index: number; windowId?: number }) => Promise<Tab | Tab[]>) | undefined
    function get(tabId: number): Promise<Tab>
    function sendMessage(tabId: number, message: unknown, options?: { frameId?: number }): Promise<unknown>
    const getZoom: ((this: typeof chrome.tabs, tabId: number) => Promise<number>) | undefined
    const setZoom: ((this: typeof chrome.tabs, tabId: number, zoom: number) => Promise<void>) | undefined
    const onActivated: { addListener(cb: (info: { tabId: number }) => void): void }
    const onCreated: { addListener(cb: (tab: Tab) => void): void }
    const onUpdated: {
      addListener(cb: (tabId: number, change: { status?: string; url?: string }, tab: Tab) => void): void
    }
    const onRemoved: { addListener(cb: (tabId: number) => void): void }
    interface MoveInfo {
      windowId: number
      fromIndex: number
      toIndex: number
    }
    const onMoved: { addListener(cb: (tabId: number, info: MoveInfo) => void): void }
    const onDetached: {
      addListener(cb: (tabId: number, info: { oldWindowId: number; oldPosition: number }) => void): void
    } | undefined
    const onAttached: {
      addListener(cb: (tabId: number, info: { newWindowId: number; newPosition: number }) => void): void
    } | undefined
  }

  const extension: { inIncognitoContext?: boolean } | undefined

  namespace action {
    const onClicked: { addListener(cb: (tab: tabs.Tab) => void): void }
    function setBadgeText(details: { tabId?: number; text: string }): Promise<void>
    function setBadgeBackgroundColor(details: { color: string }): Promise<void>
  }

  namespace history {
    interface HistoryItem {
      url?: string
      title?: string
      visitCount?: number
    }
    function search(query: {
      text: string
      maxResults?: number
      startTime?: number
    }): Promise<HistoryItem[]>
  }

  namespace bookmarks {
    interface BookmarkTreeNode {
      id: string
      title: string
      url?: string
    }
    function search(query: { query: string } | string): Promise<BookmarkTreeNode[]>
  }

  namespace windows {
    function create(props: { url?: string; tabId?: number; incognito?: boolean }): Promise<unknown>
    const update: ((windowId: number, props: { focused?: boolean }) => Promise<unknown>) | undefined
  }

  const sessions: { restore(sessionId?: string): Promise<unknown> } | undefined

  interface MessageSender {
    tab?: tabs.Tab
    url?: string
    frameId?: number
  }

  namespace runtime {
    function sendMessage(message: unknown): Promise<unknown>
    function getURL(path: string): string
    const onMessage: {
      addListener(
        cb: (
          message: unknown,
          sender: MessageSender,
          sendResponse: (response?: unknown) => void,
        ) => boolean | void,
      ): void
    }
    const onInstalled: { addListener(cb: () => void): void }
    const onStartup: { addListener(cb: () => void): void }
  }

  namespace scripting {
    interface RegisteredContentScript {
      id: string
      js?: string[]
      matches?: string[]
      excludeMatches?: string[]
      allFrames?: boolean
      runAt?: 'document_start' | 'document_end' | 'document_idle'
      persistAcrossSessions?: boolean
    }
    function getRegisteredContentScripts(filter?: { ids?: string[] }): Promise<RegisteredContentScript[]>
    function registerContentScripts(scripts: RegisteredContentScript[]): Promise<void>
    function unregisterContentScripts(filter: { ids: string[] }): Promise<void>
    function executeScript(injection: {
      target: { tabId: number }
      files: string[]
    }): Promise<unknown>
  }
}
