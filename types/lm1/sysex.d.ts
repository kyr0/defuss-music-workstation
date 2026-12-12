import { type Bank } from '../pack';
/** Encode the LM-1 native current-program/current-combi and 50/100-slot bank dumps. */
export declare function encodeLM1Dump(bank: Bank, kind: 'program' | 'combi', slot?: number, channel?: number): Uint8Array;
