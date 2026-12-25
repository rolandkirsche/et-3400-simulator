import { programs } from '../programs/programs.js';
import { Et3400 } from './modules/Et3400.js';
import { ExamineController } from '../examinables/ExamineController.js';
import { keypad } from './modules/keypad.js';
import { AutoLoader } from './modules/AutoLoader.js';
import { Eta3400, ROM_BASE, ROM_SIZE, BASIC_COLD_START } from './modules/Eta3400.js';
import { H9Terminal } from './modules/H9Terminal.js';

/**
 * Create a listener for the keydown event
 * @param {object} keyData data for the key
 * @returns {function} listener for the keydown event
 */
function makeKeyDownListener(keyData) {
    const { simulator, keyCode, keyboardActivation } = keyData;
    const element = document.querySelector(simulator);
    return function(event) {
        if (globalThis.modalOpen) {
            return;
        }
        event.preventDefault();
        if (event.key.toUpperCase() === keyboardActivation) {
            animateKeyDown(element);
            if (!globalThis.et3400.powered) return;
            globalThis.et3400.pressKey(keyCode);
        }
    };
}

/**
 * Create a listener for the keyup event
 * @param {object} keyData data for the key
 * @returns {function} listener for the keyup event
 */
function makeKeyUpListener(keyData) {
    const { simulator, keyCode, keyboardActivation } = keyData;
    const element = document.querySelector(simulator);
    return function(event) {
        event.preventDefault();
        if (event.key.toUpperCase() === keyboardActivation) {
            animateKeyUp(element);
            if (!globalThis.et3400.powered) return;
            globalThis.et3400.releaseKey(keyCode);
        }
    };
}

/**
 * Create a listener for the click event
 * @param {object} keyData data for the key that is being clicked
 * @returns {function} listener for the click event
 */
function makeClickListener(keyData) {
    const { simulator, keyCode } = keyData;
    const element = document.querySelector(simulator);
    return function() {
        // Animate the key press
        animateKeyDown(element);
        window.setTimeout(() => animateKeyUp(element), 100);
        // If there's no power, do nothing
        if (!globalThis.et3400.powered) return;
        // Prevent default action in case the active page is embedded
        event.preventDefault();
        // Handle the logic of a key press
        globalThis.et3400.pressKey(keyCode);
        window.setTimeout(() => globalThis.et3400.releaseKey(keyCode), 50);
    };
}

/**
 * Returns a list of elements under the cursor on a click event
 * @param {MouseEvent} event Event object
 * @returns {HTMLElement[]}
 */
function getElementsUnderClick(event) {
    const { clientX, clientY } = event;
    const elements = document.elementsFromPoint(clientX, clientY);
    return elements;
}

/**
 * Handles the examine click event
 * @param {MouseEvent} event The event object
 * @returns {false}
 */
function examineClickHandler(event) {
    if (!document.querySelector('#simulator-svg').classList.contains('examine-mode')) {
        return false;
    }
    const elements = getElementsUnderClick(event);
    const elementCount = elements.length;
    for (let index = 0; index < elementCount; index++) {
        let element = elements[index];
        console.dir(element);
        while (element.id !== 'simulator-svg') {
            if (element.classList.contains('examinable')) {
                globalThis.et3400.examineController.display(element);
                return false;
            }
            element = element.parentElement;
        }
    }
    return false;
}

/**
 * Closes a dialog
 * @param {Event} event The event object
 * @returns {false} Always returns false
 */
function closeDialog(event) {
    const element = event.target;
    element?.closest('dialog')?.close();
    globalThis.modalOpen = false;
    return false;
}

/**
 * Handles the registration of mouse and keybaord listeners for the simulator
 * @param {Document} document 
 */
function registerListeners(document = globalThis.document) {
    const powerCycle = () => {
        globalThis.et3400.powerButton();
        const menuPowerSpan = document.querySelector('#menu-power-button>span');
        const current = menuPowerSpan.innerText;
        menuPowerSpan.innerText = current === 'On' ? 'Off' : 'On';
    };
    document.querySelector('#menu-power-button').addEventListener('click', powerCycle);
    // Register Listener on the Simulator Power Button
    document.querySelector('.power-switch').addEventListener('mouseup', powerCycle);
    // Register Listeners on the Power Button
    const powerButtons = [...document.querySelectorAll('.power-button')];
    powerButtons[0].addEventListener('mouseup', powerCycle);
    powerButtons[1].addEventListener('mouseup', powerCycle);
    // Loop Through Keys on Keypad
    for (const property in keypad) {
        const keyData = keypad[property];
        // Register keyboard listeners on the document
        const element = document.querySelector(keyData.selector);
        const keyUpDownAbortController = new AbortController();
        keyData.abortControllers.keyUpDown = keyUpDownAbortController;
        document.addEventListener('keydown', makeKeyDownListener(keyData), { keyUpDownAbortController });
        document.addEventListener('keyup', makeKeyUpListener(keyData), { keyUpDownAbortController });
        // Register click listeners on the keypad
        element.addEventListener('click', makeClickListener(keyData));
        // Register click listeners on the Simulator
        const simulatorElement = document.querySelector(keyData.simulator);
        const clickAbortController = new AbortController();
        keyData.abortControllers.click = clickAbortController;
        simulatorElement.addEventListener('click', makeClickListener(keyData), { clickAbortController });
    }
    // Popout Window
    document.querySelector('#menu-popout-button').addEventListener('click', doPopout);
    // DIP Switches
    const dipSwitches = [...document.querySelector('#dip-switches').children];
    const dipSwitchCount = dipSwitches.length;
    for (let index = 0; index < dipSwitchCount; index++) {
        const dip = dipSwitches[index];
        dip.addEventListener('click', (event) => {
            const elements = getElementsUnderClick(event);
            const elementCount = elements.length;
            for (let index = 0; index < elementCount; index++) {
                const element = elements[index];
                const target = element.parentElement.parentElement;
                if (target.classList.contains('dip-switch')) {
                    target.classList.toggle('on');
                    break;
                }
            }
        });
    }
    document.querySelector('#menu-examine-button').addEventListener('click', () => {
        document.querySelector('#simulator-svg').classList.toggle('examine-mode');
    });
    const dialogCloseButtons = document.querySelectorAll('.close-dialog');
    const buttonCount = dialogCloseButtons.length;
    for (let index = 0; index < buttonCount; index++) {
        const button = dialogCloseButtons[index];
        button.addEventListener('click', closeDialog);
    }
    document.querySelector('#menu-autoload-button').addEventListener('click', () => {
        document.querySelector('#autoload-modal').showModal();
        globalThis.modalOpen = true;
    });

    document.querySelector('#autoload-load').addEventListener('click', () => {
        const form = document.querySelector('#autoload-form');
        const formData = new FormData(form);
        const startAddress = formData.get('start-address');
        const program = formData.get('program-contents');
        const loadString = `${startAddress} ${program}`;
        globalThis.autoloader.loadProgram(loadString);
        globalThis.modalOpen = false;
        document.querySelector('#autoload-modal').close();
    });
}

/**
 * Animates a key being pressed down
 * @param {HTMLElement} element the key element to animate
 */
function animateKeyDown(element) {
    const boundingBox = element.getBBox();
    const x = boundingBox.x;
    const xCenter = boundingBox.width / 2;
    const y = boundingBox.y;
    const yCenter = boundingBox.height / 2;
    element.setAttribute('transform', `translate(${xCenter + x},${yCenter + y}) scale(0.925, 0.925) translate(${-xCenter - x},${-yCenter - y})`);
}

/**
 * Animates a key being released
 * @param {HTMLElement} element the key element to animate
 */
function animateKeyUp(element) {
    element.setAttribute('transform', '');
}

/**
 * Opens a new window with the popout.html file
 */
function doPopout() {
    globalThis.popout = window.open('./popout.html', '_blank');
}

/**
 * Forces the CPU to start executing at the given address, mirroring what
 * keying in "PC <address> DO" on the base ET-3400's own keypad would do.
 * @param {number} address
 */
function jumpEta3400Cpu(address) {
    const mpu = globalThis.et3400.microprocessor;
    mpu.HALT(0);
    mpu.programCounter = address;
    mpu.HALT(1);
}

/**
 * Switches between page 1 (ET-3400 trainer) and page 2 (H9 terminal).
 * @param {'et3400'|'h9'} page
 */
function showPage(page) {
    const isTerminal = page === 'h9';
    document.body.classList.toggle('page-h9', isTerminal);
    document.querySelector('#eta3400-terminal-panel').hidden = !isTerminal;
    document.querySelector('#page-h9-button').classList.toggle('active', isTerminal);
    document.querySelector('#page-et3400-button').classList.toggle('active', !isTerminal);
    window.scrollTo(0, 0);
    if (isTerminal) {
        document.querySelector('#eta3400-terminal-screen').focus({ preventScroll: true });
    } else {
        document.activeElement?.blur();
    }
}

/** The terminal needs a running trainer, so switch it on if necessary. */
function ensurePower() {
    if (!globalThis.et3400.powered) {
        globalThis.et3400.powerButton();
    }
}

/**
 * Shows the terminal and jumps into the Monitor, unless the CPU already is
 * running inside the accessory ROM. On real hardware this is "PC 1400 DO".
 */
function doShowTerminal() {
    showPage('h9');
    ensurePower();
    const mpu = globalThis.et3400.microprocessor;
    if (mpu.programCounter < ROM_BASE || mpu.programCounter >= ROM_BASE + ROM_SIZE) {
        jumpEta3400Cpu(ROM_BASE);
    }
}

/** Restarts the Monitor, which prints its "MON>" prompt. */
function doStartEta3400Monitor() {
    showPage('h9');
    ensurePower();
    jumpEta3400Cpu(ROM_BASE);
}

/**
 * Shows the terminal and cold-starts Tiny BASIC, printing its "HTB1" banner
 * and discarding any previously entered program.
 */
function doStartEta3400Basic() {
    showPage('h9');
    ensurePower();
    globalThis.et3400.expansionBoard.pia.initializeTerminalPort();
    jumpEta3400Cpu(BASIC_COLD_START);
}

/** The H9 terminal coupled to the ETA-3400's serial port. */
let h9;

/** True between the local echo of Enter and the next line feed. */
let lineFeedPending = false;

/**
 * Writes a byte sent by the ETA-3400 expansion board's PIA to the terminal.
 * @param {number} byte
 */
function eta3400TerminalWrite(byte) {
    // After Enter the cursor only returns; the line feed is normally the
    // host's (CR LF). Add it here if the host answers without one.
    // Tiny BASIC pads CR LF with NUL/DEL bytes; those don't count.
    if (lineFeedPending && (byte === 0x0A || (byte >= 0x20 && byte < 0x7F))) {
        if (byte !== 0x0A) {
            h9.put(0x0A);
        }
        lineFeedPending = false;
    }
    h9.put(byte);
}

/** Sends a BREAK from the terminal. */
function sendEta3400Break() {
    globalThis.et3400.expansionBoard.pia.sendBreak();
}

/** Wires up the H9's keys and the cassette controls below the terminal. */
function registerTerminalControls() {
    const screen = document.querySelector('#eta3400-terminal-screen');
    for (const button of document.querySelectorAll('[data-h9]')) {
        button.addEventListener('click', () => {
            const action = button.dataset.h9;
            if (action === 'break') {
                sendEta3400Break();
            } else if (action === 'rows') {
                h9.resize(h9.rows === 12 ? 24 : 12);
            } else {
                h9[action]();
            }
            screen.focus();
        });
    }
    const tape = () => globalThis.et3400.expansionBoard.tape;
    const file = document.querySelector('#tape-file');
    document.querySelector('#tape-rewind').addEventListener('click', () => tape().rewind());
    document.querySelector('#tape-new').addEventListener('click', () => tape().insert());
    document.querySelector('#tape-load').addEventListener('click', () => file.click());
    document.querySelector('#tape-save').addEventListener('click', () => {
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob([new Uint8Array(tape().bytes)]));
        link.download = 'et3400.tape';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    });
    file.addEventListener('change', async () => {
        if (file.files.length) {
            tape().insert(new Uint8Array(await file.files[0].arrayBuffer()));
            file.value = '';
        }
    });
}

/** Shows how much is on the tape and where it is. */
function showTapeStatus() {
    const { bytes, position } = globalThis.et3400.expansionBoard.tape;
    document.querySelector('#tape-status').textContent = bytes.length
        ? `Kassette: ${bytes.length} Bytes, Position ${position}`
        : 'Kassette: leer';
}

/**
 * Handles the message event sent from the popout window.
 * @param {MessageEvent} event The received message event
 */
function onMessage({ data }) {
    if (typeof data !== 'string') {
        data = String(data);
    }
    const [action, operand] = data.split(':');
    if (action === 'releaseKey') {
        globalThis.et3400.releaseKey(operand);
    } else if (action === 'pressKey') {
        globalThis.et3400.pressKey(operand);
    } else if (action === 'sendDisplayData') {
        const currentDisplayHtml = document.querySelector('#plaintext-display').innerHTML;
        globalThis.popout.postMessage(`updateDisplay:${currentDisplayHtml}`, '*');
    }
}

/**
 * Disables the Edge mini menu.
 * Thanks to Luis Lobo; Source:
 * https://stackoverflow.com/questions/71649638/prevent-context-menu-in-edge-when-text-is-selected/71784670#71784670
 */
function disableEdgeMiniMenu() {
    window.addEventListener('mouseup', (event) => {
        event.preventDefault();
    });
    window.addEventListener('dblclick', () => {
        window.getSelection().empty();
    });
}

/**
 * Handles the segment test mouse down event
 */
function segmentTestMouseDownHandler() {
    if (document.querySelector('#simulator-svg').classList.contains('examine-mode') || !globalThis.et3400.powered) {
        return;
    }
    document.querySelector('#Displays').classList.add('segment-test-active');
}

/**
 * Main function for the simulator
 */
window.addEventListener('load', () => {
    window.addEventListener('message', onMessage, false);
    registerListeners();
    globalThis.et3400 = new Et3400();
    window.autoloader = new AutoLoader(globalThis.et3400);
    globalThis.et3400.expansionBoard = new Eta3400({
        onSerialTx: eta3400TerminalWrite,
        onTapeChange: showTapeStatus
    });
    h9 = new H9Terminal(document.querySelector('#h9-canvas'));
    setInterval(() => h9.render(), 120);
    registerTerminalControls();
    document.querySelector('#page-et3400-button').addEventListener('click', () => showPage('et3400'));
    document.querySelector('#page-h9-button').addEventListener('click', doShowTerminal);
    document.querySelector('#h9-monitor').addEventListener('click', doStartEta3400Monitor);
    document.querySelector('#h9-basic').addEventListener('click', doStartEta3400Basic);
    document.querySelector('#menu-eta3400-basic-button').addEventListener('click', doStartEta3400Basic);
    document.querySelector('#eta3400-terminal-screen').addEventListener('keydown', (event) => {
        event.preventDefault();
        // Stop this from also bubbling up to the document-level keypad
        // listeners in registerListeners() - e.g. typing "D" here must not
        // also press the physical DO key.
        event.stopPropagation();
        let code = null;
        let echo = null;
        if (event.ctrlKey && event.key.toLowerCase() === 'c') {
            sendEta3400Break();
            return;
        }
        if (event.key === 'Enter') {
            code = 0x0D;
            // The real Monitor never echoes input (see Eta3400 module docs);
            // echo locally so typing is visible.
            echo = 0x0D;
        } else if (event.key === 'Backspace') {
            code = 0x08;
            echo = 0x08;
        } else if (event.key === 'Escape') {
            // Exits the Monitor's display/alter mode (M/I commands) back to
            // the MON> prompt - see Software Reference Manual p.9. No visible
            // echo: like CR/BS, this is a control code, not a printed char.
            code = 0x1B;
        } else if (event.ctrlKey && event.key.length === 1 && /[a-zA-Z]/.test(event.key)) {
            code = event.key.toUpperCase().charCodeAt(0) - 64;
        } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
            /* The real Monitor/Tiny BASIC only recognize uppercase input (period
               terminal keyboards had no lowercase); fold typed letters to match. */
            code = event.key.toUpperCase().charCodeAt(0);
            echo = code;
        }
        if (code !== null) {
            globalThis.et3400.expansionBoard.pia.receiveByte(code);
        }
        if (echo !== null) {
            eta3400TerminalWrite(echo);
            if (echo === 0x0D) {
                lineFeedPending = true;
            } else if (echo === 0x08) {
                eta3400TerminalWrite(0x20);
                eta3400TerminalWrite(0x08);
            }
        }
    });
    document.querySelector('#eta3400-terminal-screen').addEventListener('keyup', (event) => {
        // Without this, keyup still bubbles to the document-level keypad
        // listeners in registerListeners() even though keydown was stopped
        // above - and Escape's keyup is the physical RESET button's keyup,
        // which calls Et3400.reset() and would wipe the ETA-3400 session.
        event.preventDefault();
        event.stopPropagation();
    });
    globalThis.et3400.powerOff();
    globalThis.loadHex = function(...args) {
        if (args.length === 1) {
            return globalThis.et3400.loadHex(0, args[0]);
        }
        return globalThis.et3400.loadHex(...args);
    };
    if (/Edg\//.test(window.navigator.userAgent || '')) {
        disableEdgeMiniMenu();
    }
    globalThis.programs = programs;
    globalThis.et3400.examineController = new ExamineController();
    document.querySelector('#simulator-svg').addEventListener('click', examineClickHandler);
    document.querySelector('#Test_Leads').addEventListener('mousedown', segmentTestMouseDownHandler);
});
