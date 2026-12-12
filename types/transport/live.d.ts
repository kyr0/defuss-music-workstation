export declare function connectWorkstation(context: BaseAudioContext, workletUrl: string | URL, wasm: ArrayBuffer | WebAssembly.Module, pack: ArrayBuffer): Promise<AudioWorkletNode>;
/** Initialize at the first render quantum, including on an OfflineAudioContext. */
export declare function createScheduledWorklet(context: BaseAudioContext, workletUrl: string | URL, wasm: ArrayBuffer | WebAssembly.Module, buffer: ArrayBuffer, events: {
    frame: number;
    data: number[];
}[]): Promise<AudioWorkletNode>;
