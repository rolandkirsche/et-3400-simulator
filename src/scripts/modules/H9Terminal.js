/**
 * Heathkit H9 video terminal (80 x 12, upper case only; 24 rows was a
 * historical upgrade). Ported from rolandkirsche/the-final-H8-H9.
 */

// 5x7 character set, column bytes, bit 0 = top dot row, ASCII 0x20-0x5F
const H9_FONT = ('0000000000 00005F0000 0007000700 147F147F14 242A7F2A12 2313086462 3649552250 0005030000 ' +
  '001C224100 0041221C00 14083E0814 08083E0808 0050300000 0808080808 0060600000 2010080402 ' +
  '3E5149453E 00427F4000 4261514946 2141454B31 1814127F10 2745454539 3C4A494930 0171090503 ' +
  '3649494936 064949291E 0036360000 0056360000 0814224100 1414141414 0041221408 0201510906 ' +
  '324979413E 7E1111117E 7F49494936 3E41414122 7F4141221C 7F49494941 7F09090901 3E4149497A ' +
  '7F0808087F 00417F4100 2040413F01 7F08142241 7F40404040 7F020C027F 7F0408107F 3E4141413E ' +
  '7F09090906 3E4151215E 7F09192946 4649494931 01017F0101 3F4040403F 1F2040201F 3F4038403F ' +
  '6314081463 0708700807 6151494543 007F414100 0204081020 0041417F00 0402010204 4040404040')
  .split(/\s+/).map(h=>[0,2,4,6,8].map(i=>parseInt(h.substr(i,2),16)));
export class H9Terminal {
    static COLS = 80;

    constructor(canvas, rows = 12) {
        this.canvas = canvas;
        this.resize(rows);
    }

    /** Sets the number of lines (12 or 24) and clears the screen. */
    resize(rows) {
        this.rows = rows;
        this.buf = Array.from({ length: rows }, () => Array(H9Terminal.COLS).fill(' '));
        this.home();
    }

    put(byte) {
        const code = byte & 0x7F;
        if (code === 0x0D) {
            this.col = 0;
        } else if (code === 0x0A) {
            this.newline();
        } else if (code === 0x08) {
            this.cursorLeft();
        } else if (code >= 0x20 && code < 0x7F) {
            this.buf[this.row][this.col] = String.fromCharCode(code).toUpperCase();
            if (++this.col >= H9Terminal.COLS) {
                this.col = 0;
                this.newline();
            }
        }
    }

    newline() {
        if (++this.row >= this.rows) {
            this.buf.shift();
            this.buf.push(Array(H9Terminal.COLS).fill(' '));
            this.row = this.rows - 1;
        }
    }

    home() {
        this.row = 0;
        this.col = 0;
    }

    cursorUp() { if (this.row > 0) this.row--; }
    cursorDown() { if (this.row < this.rows - 1) this.row++; }
    cursorLeft() { if (this.col > 0) this.col--; }
    cursorRight() { if (this.col < H9Terminal.COLS - 1) this.col++; }
    eraseToEndOfLine() { this.buf[this.row].fill(' ', this.col); }

    eraseToEndOfPage() {
        this.eraseToEndOfLine();
        for (let row = this.row + 1; row < this.rows; row++) this.buf[row].fill(' ');
    }

    eraseScreen() {
        for (const line of this.buf) line.fill(' ');
        this.home();
    }

    /** @returns {string} The screen contents as text. */
    text() {
        return this.buf.map((line) => line.join('').trimEnd()).join('\n').trimEnd();
    }

    render() {
        const canvas = this.canvas;
        const dpr = window.devicePixelRatio || 1;
        const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
        const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
        if (canvas.width !== w || canvas.height !== h) {
            canvas.width = w;
            canvas.height = h;
        }
        const context = canvas.getContext('2d');
        const cw = w / H9Terminal.COLS, ch = h / this.rows;
        const p = cw / 6.6;
        const gh = ch * (this.rows === 24 ? 0.64 : 0.45), rp = gh / 7;
        const yo = (ch - gh) / 2;
        context.clearRect(0, 0, w, h);
        context.fillStyle = '#7dffd6';
        this.buf.forEach((line, r) => line.forEach((character, c) => {
            const glyph = character !== ' ' && H9_FONT[character.charCodeAt(0) - 32];
            if (!glyph) return;
            const x0 = c * cw + (cw - 5 * p) / 2, y0 = r * ch + yo;
            glyph.forEach((bits, gc) => {
                for (let gr = 0; gr < 7; gr++) {
                    if (bits & (1 << gr)) context.fillRect(x0 + gc * p, y0 + gr * rp, p * 1.1, rp * 0.7);
                }
            });
        }));
        if (Math.floor(Date.now() / 450) % 2 === 0) {
            context.fillRect(this.col * cw + (cw - 5.4 * p) / 2, this.row * ch + yo, p * 5.4, gh);
        }
    }
}
