// Minimal strict TypeScript declarations for Chrome Extension MV3 APIs
// so both extension builds and the web preview compile cleanly with zero external type conflicts.

declare namespace chrome {
  namespace runtime {
    interface MessageSender {
      tab?: tabs.Tab;
      frameId?: number;
      url?: string;
    }
    interface InstalledDetails {
      reason: string;
    }
    const lastError: { message?: string } | undefined;
    function getURL(path: string): string;
    function sendMessage<T = unknown, R = unknown>(
      message: T,
      callback?: (response: R) => void
    ): Promise<R>;
    const onMessage: {
      addListener(
        callback: (
          message: any,
          sender: MessageSender,
          sendResponse: (response?: any) => void
        ) => boolean | void
      ): void;
      removeListener(callback: (...args: any[]) => void): void;
    };
    const onInstalled: {
      addListener(callback: (details: InstalledDetails) => void): void;
    };
  }

  namespace storage {
    interface StorageArea {
      get(
        keys?: string | string[] | Record<string, unknown> | null
      ): Promise<Record<string, any>>;
      set(items: Record<string, unknown>): Promise<void>;
      remove(keys: string | string[]): Promise<void>;
    }
    const local: StorageArea;
    const session: StorageArea | undefined;
    const onChanged: {
      addListener(
        callback: (
          changes: Record<string, { oldValue?: unknown; newValue?: unknown }>,
          areaName: string
        ) => void
      ): void;
      removeListener(callback: (...args: any[]) => void): void;
    };
  }

  namespace tabs {
    interface Tab {
      id?: number;
      url?: string;
      title?: string;
      active?: boolean;
      favIconUrl?: string;
    }
    function query(queryInfo: { active?: boolean; currentWindow?: boolean }): Promise<Tab[]>;
    function get(tabId: number): Promise<Tab>;
    function update(tabId: number, updateProperties: { url?: string }): Promise<Tab>;
    function goBack(tabId?: number): Promise<void>;
    function sendMessage<T = unknown, R = unknown>(tabId: number, message: T): Promise<R>;
    function create(createProperties: { url: string }): Promise<Tab>;
    const onRemoved: {
      addListener(callback: (tabId: number) => void): void;
    };
    const onActivated: {
      addListener(callback: (activeInfo: { tabId: number; windowId: number }) => void): void;
    };
  }

  namespace webNavigation {
    interface WebNavigationTransitionDetails {
      tabId: number;
      url: string;
      frameId: number;
      timeStamp: number;
    }
    const onBeforeNavigate: {
      addListener(
        callback: (details: WebNavigationTransitionDetails) => void,
        filters?: { url?: Array<{ schemes?: string[] }> }
      ): void;
    };
    const onCommitted: {
      addListener(
        callback: (details: WebNavigationTransitionDetails) => void,
        filters?: { url?: Array<{ schemes?: string[] }> }
      ): void;
    };
  }

  namespace action {
    function setBadgeText(details: { text: string; tabId?: number }): Promise<void>;
    function setBadgeBackgroundColor(details: { color: string; tabId?: number }): Promise<void>;
    function setBadgeTextColor(details: { color: string; tabId?: number }): Promise<void>;
    function setTitle(details: { title: string; tabId?: number }): Promise<void>;
    function openPopup(): Promise<void>;
  }

  namespace commands {
    interface Command {
      name?: string;
      description?: string;
      shortcut?: string;
    }
    function getAll(): Promise<Command[]>;
    const onCommand: {
      addListener(callback: (command: string, tab?: tabs.Tab) => void): void;
      removeListener(callback: (command: string, tab?: tabs.Tab) => void): void;
    };
  }

  namespace notifications {
    interface NotificationOptions {
      type: 'basic' | 'image' | 'list' | 'progress';
      iconUrl: string;
      title: string;
      message: string;
      priority?: number;
    }
    function create(
      notificationId: string,
      options: NotificationOptions
    ): Promise<string>;
  }

  namespace downloads {
    interface DownloadItem {
      id: number;
      filename: string;
      url: string;
      referrer?: string;
      finalUrl?: string;
      danger?: string;
      fileSize?: number;
      mime?: string;
      state?: string;
    }
    const onCreated: {
      addListener(callback: (item: DownloadItem) => void): void;
    };
    const onDeterminingFilename: {
      addListener(
        callback: (
          item: DownloadItem,
          suggest: (suggestion?: { filename?: string; conflictAction?: string }) => void
        ) => boolean | void
      ): void;
    };
    function pause(downloadId: number): Promise<void>;
    function cancel(downloadId: number): Promise<void>;
    function erase(query: { id: number }): Promise<number[]>;
  }

  namespace declarativeNetRequest {
    enum RuleActionType {
      BLOCK = 'block',
      REDIRECT = 'redirect',
      ALLOW = 'allow',
    }
    enum ResourceType {
      MAIN_FRAME = 'main_frame',
      SUB_FRAME = 'sub_frame',
    }
    interface Rule {
      id: number;
      priority?: number;
      action: {
        type: string;
        redirect?: { extensionPath?: string; url?: string };
      };
      condition: {
        urlFilter?: string;
        regexFilter?: string;
        isUrlFilterCaseSensitive?: boolean;
        resourceTypes?: string[];
      };
    }
    function getDynamicRules(): Promise<Rule[]>;
    function updateDynamicRules(options: {
      removeRuleIds?: number[];
      addRules?: Rule[];
    }): Promise<void>;
  }

  namespace offscreen {
    enum Reason {
      AUDIO_PLAYBACK = 'AUDIO_PLAYBACK',
    }
    interface CreateParameters {
      url: string;
      reasons: Reason[] | string[];
      justification: string;
    }
    function createDocument(parameters: CreateParameters): Promise<void>;
    function hasDocument(): Promise<boolean>;
    function closeDocument(): Promise<void>;
  }

  namespace sidePanel {
    interface OpenOptions {
      tabId?: number;
      windowId?: number;
    }
    function open(options: OpenOptions): Promise<void>;
    function setPanelBehavior(behavior: { openPanelOnActionClick?: boolean }): Promise<void>;
  }

  namespace contextMenus {
    interface CreateProperties {
      id?: string;
      title?: string;
      contexts?: string[];
    }
    interface OnClickData {
      menuItemId: string | number;
      linkUrl?: string;
      pageUrl?: string;
      srcUrl?: string;
    }
    function removeAll(callback?: () => void): void;
    function create(createProperties: CreateProperties, callback?: () => void): string | number;
    const onClicked: {
      addListener(callback: (info: OnClickData, tab?: tabs.Tab) => void): void;
    };
  }
}

interface Window {
  chrome?: typeof chrome;
}
