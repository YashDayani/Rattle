export interface CommandEvents {
  onCommand: {
    addListener(listener: (command: string, tab?: { id?: number }) => void): void;
  };
}

/** Connects the Chrome keyboard command to the one global dictation session. */
export const bindCommandListener = (commands: CommandEvents, onToggle: (tabId?: number) => Promise<unknown>): void => {
  commands.onCommand.addListener((command, tab) => {
    if (command === 'toggle-dictation') void onToggle(tab?.id);
  });
};
