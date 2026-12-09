// Words that differ between the Mac and Windows, so each sees its own.
import { platform } from './host.js';

export const onWindows = platform === 'windows' || (platform === 'browser' && /Win/.test(navigator.platform));

export const OS = onWindows
  ? {
    computer: 'PC', // this PC, another PC
    system: 'Windows',
    files: 'File Explorer',
    bin: 'the Recycle Bin',
    keyStore: 'Windows Credential Manager',
    sleeps: 'the PC sleeps or is locked',
  }
  : {
    computer: 'Mac',
    system: 'macOS',
    files: 'Finder',
    bin: 'the Mac’s Trash',
    keyStore: 'this Mac’s Keychain',
    sleeps: 'the Mac sleeps or its screen locks',
  };
