import type {
  BlackHoleRenderer,
  CameraPresetId,
  TelemetrySnapshot,
} from '../engine/BlackHoleRenderer';

interface SliderRowBinding {
  input: HTMLInputElement;
  valueEl: HTMLSpanElement;
  format: (val: number) => string;
}

export class ControlDrawer {
  private readonly root: HTMLElement;
  private readonly engine: BlackHoleRenderer;
  private readonly panel: HTMLElement;
  private readonly collapsedBtn: HTMLButtonElement;
  private readonly fpsEl: HTMLSpanElement;
  private readonly telemetryEl: HTMLSpanElement;
  private readonly gridBtn: HTMLButtonElement;
  private readonly presetButtons = new Map<CameraPresetId, HTMLButtonElement>();
  private readonly sliders: SliderRowBinding[] = [];
  private isOpen = false;

  constructor(root: HTMLElement, engine: BlackHoleRenderer) {
    this.root = root;
    this.engine = engine;

    const params = engine.getParams();

    // Collapsed toggle button (minimal 1px hairline pill on load)
    this.collapsedBtn = document.createElement('button');
    this.collapsedBtn.type = 'button';
    this.collapsedBtn.className = 'drawer-toggle-pill';
    this.collapsedBtn.setAttribute('aria-expanded', 'false');
    this.collapsedBtn.setAttribute('aria-label', 'Open instrument controls');
    this.collapsedBtn.innerHTML = `<span class="toggle-glyph">+</span><span class="toggle-label">INSTRUMENT</span>`;
    this.collapsedBtn.addEventListener('click', () => this.setOpen(true));

    // Expanded scientific instrument drawer
    this.panel = document.createElement('aside');
    this.panel.className = 'instrument-drawer is-hidden';
    this.panel.setAttribute('aria-label', 'Schwarzschild renderer controls');

    // Header
    const header = document.createElement('div');
    header.className = 'drawer-header';

    const title = document.createElement('span');
    title.className = 'drawer-title';
    title.textContent = 'SCHWARZSCHILD // RK4';

    const headerRight = document.createElement('div');
    headerRight.className = 'drawer-header-right';

    this.fpsEl = document.createElement('span');
    this.fpsEl.className = 'drawer-fps';
    this.fpsEl.textContent = '60 FPS';

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'drawer-close';
    closeBtn.setAttribute('aria-label', 'Collapse instrument controls');
    closeBtn.textContent = '—';
    closeBtn.addEventListener('click', () => this.setOpen(false));

    headerRight.append(this.fpsEl, closeBtn);
    header.append(title, headerRight);

    // Camera presets section
    const presetsSection = document.createElement('div');
    presetsSection.className = 'drawer-section';

    const presetsLabel = document.createElement('div');
    presetsLabel.className = 'section-label';
    presetsLabel.textContent = 'CAMERA PRESETS';

    const presetsGrid = document.createElement('div');
    presetsGrid.className = 'preset-grid';

    const presetConfigs: Array<{ id: CameraPresetId; label: string }> = [
      { id: 'edge-on', label: 'EDGE-ON' },
      { id: 'polar', label: 'POLAR' },
      { id: 'close-orbit', label: 'CLOSE ORBIT' },
    ];

    for (const cfg of presetConfigs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'preset-btn';
      btn.dataset.preset = cfg.id;
      btn.textContent = cfg.label;
      if (engine.getActivePreset() === cfg.id) {
        btn.classList.add('is-active');
      }
      btn.addEventListener('click', () => {
        this.engine.setCameraPreset(cfg.id);
        this.syncPresetHighlight(cfg.id);
      });
      this.presetButtons.set(cfg.id, btn);
      presetsGrid.appendChild(btn);
    }

    presetsSection.append(presetsLabel, presetsGrid);

    // Uniform sliders section
    const uniformsSection = document.createElement('div');
    uniformsSection.className = 'drawer-section';

    const uniformsLabel = document.createElement('div');
    uniformsLabel.className = 'section-label';
    uniformsLabel.textContent = 'RELATIVISTIC PARAMETERS';
    uniformsSection.appendChild(uniformsLabel);

    uniformsSection.append(
      this.createSliderRow(
        'BLACK HOLE MASS',
        '0.50',
        '2.20',
        '0.01',
        params.mass,
        (v) => `${v.toFixed(2)} M₀`,
        (v) => this.engine.setMass(v)
      ),
      this.createSliderRow(
        'DISK INCLINATION',
        '-85',
        '85',
        '1',
        params.inclinationDeg,
        (v) => `${v >= 0 ? '+' : ''}${Math.round(v)}°`,
        (v) => this.engine.setInclinationDeg(v)
      ),
      this.createSliderRow(
        'DOPPLER / SPIN',
        '0.00',
        '2.00',
        '0.01',
        params.dopplerIntensity,
        (v) => `${v.toFixed(2)}×`,
        (v) => this.engine.setDopplerIntensity(v)
      ),
      this.createSliderRow(
        'EXPOSURE',
        '0.40',
        '2.40',
        '0.01',
        params.exposure,
        (v) => `${v.toFixed(2)} EV`,
        (v) => this.engine.setExposure(v)
      )
    );

    // Lensing grid toggle section
    const diagSection = document.createElement('div');
    diagSection.className = 'drawer-section';

    const gridRow = document.createElement('div');
    gridRow.className = 'toggle-row';

    const gridLabel = document.createElement('span');
    gridLabel.className = 'control-label';
    gridLabel.textContent = 'LENSING WIREFRAME GRID';

    this.gridBtn = document.createElement('button');
    this.gridBtn.type = 'button';
    this.gridBtn.className = 'toggle-btn';
    this.gridBtn.setAttribute('aria-pressed', String(params.showGrid));
    this.gridBtn.textContent = params.showGrid ? 'ON' : 'OFF';
    this.gridBtn.addEventListener('click', () => {
      const next = !this.engine.getParams().showGrid;
      this.engine.setShowGrid(next);
      this.syncGridButton(next);
    });

    gridRow.append(gridLabel, this.gridBtn);
    diagSection.appendChild(gridRow);

    // Live metric telemetry strip
    this.telemetryEl = document.createElement('div');
    this.telemetryEl.className = 'drawer-telemetry';
    this.telemetryEl.textContent = 'rs 2.00 · rph 3.00 · isco 6.00 · cam 11.2rs';

    this.panel.append(header, presetsSection, uniformsSection, diagSection, this.telemetryEl);
    this.root.append(this.collapsedBtn, this.panel);

    window.addEventListener('keydown', this.handleKeyDown);
  }

  public setOpen(open: boolean): void {
    this.isOpen = open;
    this.collapsedBtn.setAttribute('aria-expanded', String(open));
    this.collapsedBtn.classList.toggle('is-hidden', open);
    this.panel.classList.toggle('is-hidden', !open);
  }

  public updateTelemetry(snapshot: TelemetrySnapshot): void {
    this.fpsEl.textContent = `${snapshot.fps} FPS`;
    this.telemetryEl.textContent =
      `rs ${snapshot.rs.toFixed(2)} · rph ${snapshot.rPhoton.toFixed(2)} · ` +
      `isco ${snapshot.rIsco.toFixed(2)} · cam ${snapshot.cameraRadiusRs.toFixed(1)}rs`;
    this.syncPresetHighlight(snapshot.activePreset);
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
  }

  private syncPresetHighlight(active: CameraPresetId | null): void {
    for (const [id, btn] of this.presetButtons.entries()) {
      btn.classList.toggle('is-active', id === active);
    }
  }

  private syncGridButton(enabled: boolean): void {
    this.gridBtn.setAttribute('aria-pressed', String(enabled));
    this.gridBtn.classList.toggle('is-active', enabled);
    this.gridBtn.textContent = enabled ? 'ON' : 'OFF';
  }

  private createSliderRow(
    label: string,
    min: string,
    max: string,
    step: string,
    initialValue: number,
    format: (val: number) => string,
    onChange: (val: number) => void
  ): HTMLDivElement {
    const row = document.createElement('div');
    row.className = 'slider-row';

    const meta = document.createElement('div');
    meta.className = 'slider-meta';

    const labelEl = document.createElement('span');
    labelEl.className = 'control-label';
    labelEl.textContent = label;

    const valueEl = document.createElement('span');
    valueEl.className = 'control-value';
    valueEl.textContent = format(initialValue);

    meta.append(labelEl, valueEl);

    const input = document.createElement('input');
    input.type = 'range';
    input.className = 'hairline-slider';
    input.min = min;
    input.max = max;
    input.step = step;
    input.value = String(initialValue);
    input.setAttribute('aria-label', label);

    input.addEventListener('input', () => {
      const val = Number.parseFloat(input.value);
      valueEl.textContent = format(val);
      onChange(val);
    });

    this.sliders.push({ input, valueEl, format });
    row.append(meta, input);
    return row;
  }

  private readonly handleKeyDown = (e: KeyboardEvent): void => {
    if (e.target instanceof HTMLInputElement) return;
    const key = e.key.toLowerCase();
    if (key === 'g') {
      const next = !this.engine.getParams().showGrid;
      this.engine.setShowGrid(next);
      this.syncGridButton(next);
    } else if (key === 'h') {
      this.setOpen(!this.isOpen);
    } else if (key === '1') {
      this.engine.setCameraPreset('edge-on');
      this.syncPresetHighlight('edge-on');
    } else if (key === '2') {
      this.engine.setCameraPreset('polar');
      this.syncPresetHighlight('polar');
    } else if (key === '3') {
      this.engine.setCameraPreset('close-orbit');
      this.syncPresetHighlight('close-orbit');
    }
  };
}
