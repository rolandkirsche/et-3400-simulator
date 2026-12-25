import { ETA3400_ROM, ETA3400_ROM_BASE } from '../../programs/eta3400/rom.js';

/**
 * MC6821 PIA register offsets, relative to PIA_BASE.
 * Confirmed against the Heath/Wintek Monitor source (monitor.asm, "PIA
 * DEFINITION"): TERM/TERM.C address Port A (the serial terminal line),
 * TAPE/TAPE.C address Port B (the cassette interface).
 */
const PIA_ORA_DDRA = 0x00; // TERM: terminal data register / DDR A
const PIA_CRA = 0x01;      // TERM.C: terminal control register
const PIA_ORB_DDRB = 0x02; // TAPE: cassette data register / DDR B (not emulated)
const PIA_CRB = 0x03;      // TAPE.C: cassette control register

/** Base address of the PIA's four registers (monitor.asm: `ORG $1000`). */
export const PIA_BASE = 0x1000;

/** Base address and size of the Monitor + Tiny BASIC ROM (`$1400`-`$23FF`). */
export const ROM_BASE = ETA3400_ROM_BASE;
export const ROM_SIZE = 0x1000;

/**
 * Cold-start entry point of Heath/Pittman Tiny BASIC, which shares this ROM
 * with the Monitor (2K Monitor at `$1400`-`$1BFF`, 2K Tiny BASIC at
 * `$1C00`-`$23FF`). Jumping here prints the "HTB1" banner and clears any
 * previously entered program; verified against the real ROM by simulating a
 * boot and a small `PRINT`/`RUN` session.
 */
export const BASIC_COLD_START = 0x1C00;

/**
 * Entry points of the Monitor's character I/O routines. Tiny BASIC's own
 * character routines (`RCCHR`/`SNDCHR`, defined at `$1C06`/`$1C09`) simply
 * `JMP` into these same two addresses, so trapping here covers both.
 *
 * The real routines bit-bang RS-232 in software, auto-detecting the baud
 * rate from the first character's timing (see monitor.asm "BRD"/"WIB"/"WOB").
 * That only produces correct data if the emulator runs in lockstep with a
 * peer that samples/drives the same PIA pin on the same wall-clock schedule,
 * which two independent browser tabs cannot guarantee. `Eta3400.trapExecution`
 * intercepts the CPU the instant it reaches either address and substitutes an
 * instant byte transfer instead of letting the bit-bang loop run.
 */
export const OUTCH_ADDRESS = 0x1865;
export const INCH_ADDRESS = 0x18E1;

/**
 * Entry points of the Monitor's software cassette routines: OCB writes the
 * byte in accumulator A, OLT writes five seconds of leader, ICC reads one byte
 * into A with the stop bit in carry. Trapped like OUTCH/INCH above. Used by
 * the Monitor's T/P/L commands and Tiny BASIC's SAVE/LOAD.
 */
export const OCB_ADDRESS = 0x1814;
export const OLT_ADDRESS = 0x1827;
export const ICC_ADDRESS = 0x1935;

/** A virtual cassette: the recorded bytes and the current read position. */
export class CassetteTape {
    constructor(onChange) {
        this.bytes = [];
        this.position = 0;
        this.onChange = onChange || (() => {});
    }

    /** Appends a byte at the end of the tape. */
    record(byte) {
        this.bytes.push(byte & 0xFF);
        this.onChange();
    }

    /** @returns {number|undefined} The next byte, or undefined at the end. */
    play() {
        if (this.position >= this.bytes.length) {
            return undefined;
        }
        const byte = this.bytes[this.position++];
        this.onChange();
        return byte;
    }

    rewind() {
        this.position = 0;
        this.onChange();
    }

    /** Inserts another tape, rewound. */
    insert(bytes = []) {
        this.bytes = Array.from(bytes);
        this.rewind();
    }
}

/**
 * Emulates the MC6821 PIA on the ETA-3400. Only Port A (the terminal line)
 * has working data flow, driven by Eta3400.trapExecution rather than by bit
 * level reads/writes of ORA - see OUTCH_ADDRESS/INCH_ADDRESS above. Port B
 * (cassette) and the raw ORA/CRA/ORB/CRB registers otherwise behave as plain
 * read/write storage so code that pokes at them doesn't misbehave.
 */
export class Mc6821Pia {
    /** @constructor */
    constructor({ onSerialTx } = {}) {
        this.ora = 0;
        this.ddra = 0;
        this.cra = 0;
        this.orb = 0;
        this.ddrb = 0;
        this.crb = 0;
        // Invoked with each byte the Monitor/Tiny BASIC sends to the terminal.
        this.onSerialTx = onSerialTx || (() => {});
        // Bytes received from the coupled terminal, waiting to be picked up by INCH.
        this.rxQueue = [];
        // The line is held low (BREAK) until this time, in ms.
        this.breakUntil = 0;
    }

    /**
     * Sends a BREAK: holds the serial input line low for a moment, as the H9's
     * BREAK key does. Pending input is dropped.
     * @param {number} [duration] - Milliseconds.
     */
    sendBreak(duration = 250) {
        this.rxQueue.length = 0;
        this.breakUntil = Date.now() + duration;
    }

    /**
     * Puts Port A into the state the Monitor's start-up code leaves it in.
     * Needed when jumping straight into Tiny BASIC: with the control register
     * still clear, the data port reads as 0, which BASIC takes for BREAK.
     */
    initializeTerminalPort() {
        this.ddra = 0x01;
        this.cra = 0x04;
    }

    /**
     * Reads a PIA register.
     * @param {number} offset - Register offset (0-3), relative to PIA_BASE.
     * @returns {number}
     */
    read(offset) {
        switch (offset) {
            case PIA_ORA_DDRA:
                if (!(this.cra & 0x04)) {
                    return this.ddra;
                }
                // Bit 7 is the serial input line, which idles high (mark).
                // Bytes are transferred by trapping INCH/OUTCH, so the line
                // always looks idle here. Reading 0 means "start bit" or
                // BREAK: Tiny BASIC's break check ($1B1F) then stops LIST
                // after the first line number.
                return Date.now() < this.breakUntil ? 0x00 : 0x80;
            case PIA_CRA:
                return this.cra;
            case PIA_ORB_DDRB:
                return (this.crb & 0x04) ? this.orb : this.ddrb;
            case PIA_CRB:
                return this.crb;
            default:
                return 0xFF;
        }
    }

    /**
     * Writes a PIA register.
     * @param {number} offset - Register offset (0-3), relative to PIA_BASE.
     * @param {number} value
     */
    write(offset, value) {
        switch (offset) {
            case PIA_ORA_DDRA:
                if (this.cra & 0x04) {
                    this.ora = value;
                } else {
                    this.ddra = value;
                }
                break;
            case PIA_CRA:
                this.cra = value;
                break;
            case PIA_ORB_DDRB:
                if (this.crb & 0x04) {
                    this.orb = value;
                } else {
                    this.ddrb = value;
                }
                break;
            case PIA_CRB:
                this.crb = value;
                break;
        }
    }

    /**
     * Sends a byte to the coupled terminal. Called from Eta3400.trapExecution
     * at OUTCH_ADDRESS, in place of the ROM's real bit-bang transmit loop.
     * @param {number} byte
     */
    transmitByte(byte) {
        this.onSerialTx(byte & 0x7F);
    }

    /**
     * Queues a byte arriving from the coupled terminal (e.g. a keystroke on
     * the H9). Consumed from Eta3400.trapExecution at INCH_ADDRESS.
     * @param {number} byte
     */
    receiveByte(byte) {
        this.rxQueue.push(byte & 0x7F);
    }

    /** @returns {boolean} Whether a received byte is waiting to be read. */
    hasQueuedByte() {
        return this.rxQueue.length > 0;
    }

    /** @returns {number} The next received byte, removing it from the queue. */
    takeQueuedByte() {
        return this.rxQueue.shift();
    }
}

/**
 * Emulates the ETA-3400 Memory and Input/Output Accessory: the PIA at
 * $1000-$1003 and the 4K Monitor+Tiny BASIC ROM at $1400-$23FF. The extra
 * RAM the real accessory adds ($0000-$0FFF) needs no emulation of its own -
 * the simulator's existing flat Memory already serves reads/writes there.
 */
export class Eta3400 {
    /** @constructor */
    constructor({ romImage, onSerialTx, onTapeChange } = {}) {
        this.rom = Eta3400.#decodeRom(romImage ?? ETA3400_ROM);
        this.pia = new Mc6821Pia({ onSerialTx });
        this.tape = new CassetteTape(onTapeChange);
    }

    /**
     * @param {string} binaryString - Raw ROM bytes as a JS "binary string"
     * (one char per byte), as produced by atob() - see programs/eta3400/rom.js.
     * @returns {Uint8Array}
     */
    static #decodeRom(binaryString) {
        const bytes = new Uint8Array(ROM_SIZE);
        const length = Math.min(ROM_SIZE, binaryString.length);
        for (let index = 0; index < length; index++) {
            bytes[index] = binaryString.charCodeAt(index);
        }
        return bytes;
    }

    /**
     * Reads a byte from the expansion board's address space.
     * @param {number} address
     * @returns {number|undefined} The byte, or undefined if this address
     * isn't decoded by the board (caller should fall back to base memory).
     */
    read(address) {
        if (address >= PIA_BASE && address < PIA_BASE + 4) {
            return this.pia.read(address - PIA_BASE);
        }
        if (address >= ROM_BASE && address < ROM_BASE + ROM_SIZE) {
            return this.rom[address - ROM_BASE];
        }
        return undefined;
    }

    /**
     * Writes a byte to the expansion board's address space.
     * @param {number} address
     * @param {number} value
     * @returns {boolean} Whether this address is decoded by the board (if
     * true, the caller should not also write to base memory).
     */
    write(address, value) {
        if (address >= PIA_BASE && address < PIA_BASE + 4) {
            this.pia.write(address - PIA_BASE, value);
            return true;
        }
        if (address >= ROM_BASE && address < ROM_BASE + ROM_SIZE) {
            return true; // ROM: writes are ignored.
        }
        return false;
    }

    /**
     * Called once per fetch/decode/execute step, before the opcode at the
     * current program counter is fetched. Substitutes an instant byte
     * transfer for the ROM's real (bit-banged, auto-baud) OUTCH/INCH - see
     * the comment on OUTCH_ADDRESS/INCH_ADDRESS for why.
     * @param {import('./Microprocessor.js').Microprocessor} microprocessor
     * @returns {boolean} True if this call was handled: the caller should
     * skip the normal fetch/execute for this step.
     */
    trapExecution(microprocessor) {
        const address = microprocessor.programCounter;
        if (address === OUTCH_ADDRESS) {
            this.pia.transmitByte(microprocessor.accumulatorA);
            microprocessor.RTS();
            return true;
        }
        if (address === INCH_ADDRESS) {
            if (!this.pia.hasQueuedByte()) {
                // Park here rather than let the real (unreliable, see
                // OUTCH_ADDRESS/INCH_ADDRESS comment) bit-bang body run.
                return true;
            }
            microprocessor.accumulatorA = this.pia.takeQueuedByte();
            microprocessor.RTS();
            return true;
        }
        if (address === OCB_ADDRESS) {
            this.tape.record(microprocessor.accumulatorA);
            microprocessor.RTS();
            return true;
        }
        if (address === OLT_ADDRESS) {
            microprocessor.RTS();
            return true;
        }
        if (address === ICC_ADDRESS) {
            const byte = this.tape.play();
            if (byte === undefined) {
                // End of tape: wait, like real hardware with no signal.
                return true;
            }
            microprocessor.accumulatorA = byte;
            microprocessor.statusRegister.carry = 1;
            microprocessor.RTS();
            return true;
        }
        return false;
    }
}
