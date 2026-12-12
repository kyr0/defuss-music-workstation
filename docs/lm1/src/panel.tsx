/**
 * The workstation's front panel after the original hardware's layout (front-panel.png): master volume, the mode keys with their
 * lamps, the 40 x 2 display between VALUE, UP/DOWN, PAGE and the cursor keys A to H, the numeric keys with BANK HOLD,
 * COMPARE, REC and START/STOP, then the joystick beside 61 keys. Below it, the page's own tools: audio, MIDI, a local
 * card file, then the status and the oscillator count; the display shows the download. Every control is a defuss-shadcn
 * part (synth-panel, lcd, led, haptic-button, fader, lever, keyboard); styles.css gives them the LM-1 look. Why one markup function: the page renders
 * it once and then only writes values into it, since the parts' runtimes add their own elements after rendering.
 * VERIFIED: tests/browser.py finds and presses each kind of control by the ids given here.
 */
export type PanelActions = { key: (id: string) => void; collection: () => void };

const key = (id: string, label: string, actions: PanelActions, lamp = false, extra = '') =>
  <span class={'haptic-button-cell lm1-key ' + extra}>
    {lamp ? <span class="led" id={'led-' + id} /> : <span class="lm1-lamp-space" aria-hidden="true" />}
    <button type="button" class="haptic-button" id={'k-' + id} onClick={() => actions.key(id)} />
    <label class="haptic-button-label" for={'k-' + id}>{label}</label>
  </span>;

const fader = (id: string, label: string, value: number) =>
  <div class="fader lm1-fader" data-ticks="none" data-readout="hover" data-default={String(value)}>
    <label class="fader-label" for={id}>{label}</label>
    <input class="fader-input" type="range" id={id} min="0" max="127" step="1" value={String(value)} />
    <output class="fader-value" for={id}>{value}</output>
  </div>;

export function Panel({ actions }: { actions: PanelActions }) {
  const digit = (n: number) => key(String(n), String(n), actions);
  return <section class="synth-panel lm1" aria-label="LM-1 front panel">
    <div class="lm1-brand"><span class="lm1-maker" aria-hidden="true">defuss</span><strong class="lm1-name">LM-1</strong></div>
    <div class="lm1-controls">
      <div class="lm1-volume">{fader('master', 'MASTER VOLUME', 84)}</div>
      <div class="lm1-modes" role="group" aria-label="Mode">
        {key('int', 'INT', actions, true)}{key('card', 'CARD', actions, true)}
        {key('combi', 'COMBI', actions, true)}{key('edit-combi', 'EDIT COMBI', actions, true)}
        {key('prog', 'PROG', actions, true)}{key('edit-prog', 'EDIT PROG', actions, true)}
        {key('seq', 'SEQ', actions, true)}{key('global', 'GLOBAL', actions, true)}
      </div>
      <div class="lm1-center">
        {/* The collection selector takes the place and look of the original's PROG/SEQ DATA card slot. */}
        <label class="lm1-slot"><span>PROG/SEQ DATA</span><select id="collection" onChange={actions.collection} /></label>
        <div class="lm1-bezel">
        <div class="lm1-value">{fader('value', 'VALUE', 0)}</div>
        <div class="lm1-updown">{key('up', 'UP △', actions)}{key('down', 'DOWN ▽', actions)}</div>
        <div class="lm1-screen">
          <div class="lcd" id="lcd" data-cols="40" role="group" aria-label="Display">
            <output class="lcd-text" aria-live="polite"><span class="lcd-line">LOADING</span><span class="lcd-line"></span></output>
          </div>
          <div class="lm1-cursor" role="group" aria-label="Cursor position">
            {['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((c) => key('cur-' + c, c.toUpperCase(), actions, false, 'lm1-cursor-key'))}
            <span class="synth-panel-legend lm1-legend">CURSOR POSITION</span>
          </div>
        </div>
        <div class="lm1-page">{key('page-up', 'PAGE +', actions)}{key('page-down', 'PAGE −', actions)}</div>
        </div>
      </div>
      <div class="lm1-keypad" role="group" aria-label="Numeric keys">
        {digit(7)}{digit(8)}{digit(9)}<span />
        {digit(4)}{digit(5)}{digit(6)}{key('gain-comp', 'GAIN COMP', actions, true)}
        {digit(1)}{digit(2)}{digit(3)}{key('rec', 'REC', actions)}
        {key('bank-hold', 'BANK HOLD', actions, true)}{digit(0)}{key('compare', 'COMPARE', actions)}{key('start', 'START/STOP', actions)}
      </div>
      <div class="lm1-model" aria-hidden="true">
        <span class="lm1-stripe">LIBERTAS MUSIC 1</span>
        <small>16 OSCILLATOR PCM ENGINE<br />VARIABLE DIGITAL FILTER<br />TWO EFFECT SLOTS<br />8 TRACK SEQUENCER</small>
      </div>
    </div>
    <div class="synth-panel-keybed lm1-keybed">
      <div class="lm1-joystick">
        <div class="lever" id="joystick" role="group" aria-label="Joystick">
          <input class="lever-x" type="range" min="-8192" max="8191" step="1" value="0" aria-label="Pitch bend" />
          <input class="lever-y" type="range" min="-127" max="127" step="1" value="0" aria-label="Vibrato forward, filter back" />
        </div>
      </div>
      <div class="keyboard" id="keys" data-low="36" data-keys="61" data-labels="c" data-computer-keys="global"
        role="group" aria-label="Keyboard, 61 keys" />
    </div>
  </section>;
}

export function Tools({ actions }: { actions: { audio: () => void; midi: () => void; open: () => void; file: () => void } }) {
  return <section class="lm1-tools" aria-label="Page tools">
    <div class="lm1-tool-buttons">
      <button class="btn" data-variant="default" id="audio" type="button" onClick={actions.audio}>Enable audio</button>
      <button class="btn" data-variant="outline" id="midi" type="button" onClick={actions.midi}>Connect MIDI</button>
      <button class="btn" data-variant="outline" id="open" type="button" onClick={actions.open}>Load card…</button>
      <input id="file" type="file" accept=".dmw,.br" hidden onChange={actions.file} />
    </div>
    <p class="lm1-status"><span id="status" role="status">Loading instrument…</span><span id="voices">0 / 16 oscillators</span></p>
  </section>;
}
