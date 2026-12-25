declare function bwHarden(): number;
declare function bwSpawnApp(packedArgvNulSeparated: string): number;
declare function bwChanSend(data: Uint8Array): number;
declare function bwChanRecv(out: Uint8Array): number;
declare function bwAppAlive(): number;
declare function bwHandOver(): number;
declare function bwHoldForever(rxFd: number, txFd: number): void;
declare function bwZeroBytes(buf: Uint8Array): void;

declare function uiInit(startSettings: boolean, initJson: string): number;
declare function uiPump(eventOut: Uint8Array): number;
declare function uiTakePassword(pwOut: Uint8Array): number;
declare function uiSetState(stateJson: string): number;
declare function uiClose(): void;
