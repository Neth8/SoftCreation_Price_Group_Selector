/* SoftCreation SPGS v1.1.38 — Windows Desktop (.exe) Direct TSPL Label & ESC/POS Receipt Printer Hub */
(function () {
  'use strict';

  const STORE_KEY = 'spgs_desktop_printers_v1';
  const hasDesktopPrinter = () =>
    !!(window.SpgsDesktopPrinter && typeof window.SpgsDesktopPrinter.listPrinters === 'function');

  function loadCfg() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORE_KEY) || '{}') || {};
      return {
        labelPrinter: String(raw.labelPrinter || ''),
        labelWidthMm: Number(raw.labelWidthMm) > 0 ? Number(raw.labelWidthMm) : 75,
        labelHeightMm: Number(raw.labelHeightMm) > 0 ? Number(raw.labelHeightMm) : 50,
        labelGapMm: Number(raw.labelGapMm) >= 0 && raw.labelGapMm !== '' ? Number(raw.labelGapMm) : 2,
        receiptPrinter: String(raw.receiptPrinter || ''),
      };
    } catch (_) {
      return { labelPrinter: '', labelWidthMm: 75, labelHeightMm: 50, labelGapMm: 2, receiptPrinter: '' };
    }
  }

  function saveCfg(next) {
    const merged = { ...loadCfg(), ...next };
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(merged));
    } catch (_) {}
    updateHubDot();
    return merged;
  }

  function updateHubDot() {
    const cfg = loadCfg();
    const dot = document.getElementById('printerHubDotV1124');
    if (dot && hasDesktopPrinter()) {
      dot.classList.toggle('connected', Boolean(cfg.labelPrinter || cfg.receiptPrinter));
    }
  }

  function bytesToBase64(bytes) {
    const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < arr.length; i += chunk) {
      bin += String.fromCharCode.apply(null, arr.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  function textToBase64(str) {
    const enc = new TextEncoder();
    return bytesToBase64(enc.encode(String(str || '')));
  }

  function tsplEsc(s) {
    return String(s ?? '')
      .replace(/[^\x20-\x7E]/g, ' ')
      .replace(/"/g, "'")
      .replace(/\s+/g, ' ')
      .trim();
  }

  function escH(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /* -------------------------------------------------------------------------
   * TSPL2 Generators (203 DPI = 8 dots/mm)
   * ------------------------------------------------------------------------- */
  function buildTsplTestLabel(cfg) {
    const w = cfg.labelWidthMm || 75;
    const h = cfg.labelHeightMm || 50;
    const g = cfg.labelGapMm ?? 2;
    const wDots = Math.round(w * 8);
    const hDots = Math.round(h * 8);
    const lines = [
      `SIZE ${w} mm, ${h} mm`,
      `GAP ${g} mm, 0 mm`,
      'DIRECTION 1',
      'DENSITY 10',
      'SPEED 4',
      'CLS',
      `BOX 12,12,${Math.max(120, wDots - 12)},${Math.max(100, hDots - 12)},3`,
      'TEXT 28,28,"3",0,1,1,"SOFTCREATION SPGS"',
      `BAR 24,66,${Math.max(80, wDots - 48)},2`,
      'TEXT 28,82,"2",0,1,1,"TSPL LABEL PRINTER TEST"',
      `TEXT 28,118,"2",0,1,1,"SIZE: ${w}mm x ${h}mm (GAP ${g}mm)"`,
      `TEXT 28,154,"2",0,1,1,"PRINTER: ${tsplEsc(cfg.labelPrinter).slice(0, 26)}"`,
      `TEXT 28,190,"2",0,1,1,"DATE: ${tsplEsc(new Date().toLocaleString())}"`,
      'TEXT 28,236,"3",0,1,1,"STATUS: CONNECTED OK"',
      'PRINT 1,1',
      '',
    ];
    return lines.join('\r\n');
  }

  function buildTsplProdLabel({ type, job, boxRolls, rollPcs, copies, cfg }) {
    const w = cfg.labelWidthMm || 75;
    const h = cfg.labelHeightMm || 50;
    const g = cfg.labelGapMm ?? 2;
    const wDots = Math.round(w * 8);
    const hDots = Math.round(h * 8);
    const orderNo = tsplEsc(job?.orderNo || 'Unnumbered');
    const itemDesc = tsplEsc(job?.desc || 'ELP');
    const sizeTxt = tsplEsc(job?.size || '');
    const specTxt = tsplEsc([job?.material, job?.layout].filter(Boolean).join(' | '));
    const custTxt = tsplEsc(job?.customerName || 'Stock').slice(0, 28);
    const dateTxt = tsplEsc(typeof window.today === 'function' ? window.today() : new Date().toISOString().slice(0, 10));
    const copiesN = Math.max(1, Math.min(500, Math.floor(Number(copies || 1))));

    const cmds = [
      `SIZE ${w} mm, ${h} mm`,
      `GAP ${g} mm, 0 mm`,
      'DIRECTION 1',
      'DENSITY 10',
      'SPEED 4',
      'CLS',
      `BOX 10,10,${Math.max(160, wDots - 10)},${Math.max(120, hDots - 10)},3`,
      'TEXT 24,22,"3",0,1,1,"SOFTCREATION"',
      `TEXT ${Math.max(220, wDots - 190)},24,"2",0,1,1,"${type === 'box' ? '[BOX LABEL]' : '[ROLL LABEL]'}"`,
      `BAR 20,56,${Math.max(100, wDots - 40)},3`,
      `TEXT 24,68,"3",0,1,1,"${orderNo.slice(0, 28)}"`,
      `TEXT 24,106,"2",0,1,1,"ITEM: ${(itemDesc + ' ' + sizeTxt).trim().slice(0, 34)}"`,
      `TEXT 24,136,"2",0,1,1,"SPEC: ${specTxt.slice(0, 34)}"`,
      `BAR 20,168,${Math.max(100, wDots - 40)},2`,
    ];

    if (type === 'box') {
      const totalPcs = Number(boxRolls || 0) * Number(rollPcs || 0);
      cmds.push(
        `TEXT 24,182,"3",0,1,1,"BOX: ${boxRolls} ROLLS"`,
        `TEXT 24,222,"2",0,1,1,"TOTAL: ${totalPcs.toLocaleString('en-US')} PCS (${rollPcs}/ROLL)"`
      );
    } else {
      cmds.push(
        `TEXT 24,182,"3",0,1,1,"SIZE: ${sizeTxt.slice(0, 22)}"`,
        `TEXT 24,222,"3",0,1,1,"QTY: ${Number(rollPcs || 0).toLocaleString('en-US')} PCS/ROLL"`
      );
    }

    cmds.push(
      `BAR 20,264,${Math.max(100, wDots - 40)},2`,
      `TEXT 24,278,"2",0,1,1,"CUST: ${custTxt}"`,
      `TEXT 24,310,"2",0,1,1,"DATE: ${dateTxt}"`,
      `PRINT ${copiesN},1`,
      ''
    );
    return cmds.join('\r\n');
  }

  function buildTsplJbrLabel({ g, row, qrData, cfg }) {
    const w = cfg.labelWidthMm || 75;
    const h = cfg.labelHeightMm || 50;
    const gMm = cfg.labelGapMm ?? 2;
    const wDots = Math.round(w * 8);
    const hDots = Math.round(h * 8);
    const qrX = Math.max(330, wDots - 195);

    const lines = [
      `SIZE ${w} mm, ${h} mm`,
      `GAP ${gMm} mm, 0 mm`,
      'DIRECTION 1',
      'DENSITY 10',
      'SPEED 4',
      'CLS',
      `BOX 10,10,${Math.max(160, wDots - 10)},${Math.max(120, hDots - 10)},3`,
      'TEXT 22,22,"3",0,1,1,"SOFTCREATION"',
      `TEXT ${Math.max(220, wDots - 180)},22,"3",0,1,1,"${tsplEsc(row.code)}"`,
      `BAR 20,56,${Math.max(100, wDots - 40)},3`,
      `TEXT 22,70,"3",0,1,1,"${tsplEsc(g.size)} ${tsplEsc(g.material)}".slice(0, 26)`,
      `TEXT 22,108,"2",0,1,1,"${tsplEsc(g.layout)} | ${Number(g.pcs || 0)} pcs/roll"`,
      `TEXT 22,140,"2",0,1,1,"JBR: ${Number(row.jbrWidth || 0)}mm x ${Number(row.jbrLengthM || 0)}m"`,
      `TEXT 22,172,"2",0,1,1,"LANES: ${Number(row.lanes || 0)} | GAP: ${Number(row.gap || 0)}mm"`,
      `TEXT 22,204,"2",0,1,1,"CUT: ${Number(row.actualCutRolls || 0)} / MAX ${Number(row.theoreticalRolls || 0)}"`,
      `TEXT 22,236,"2",0,1,1,"STATUS: ${tsplEsc(row.status || '')}"`,
      `TEXT 22,272,"1",0,1,1,"BY: ${tsplEsc(row.createdBy || '-')}"`,
      `TEXT 22,298,"1",0,1,1,"${tsplEsc(row.createdAt ? new Date(row.createdAt).toLocaleString() : '')}"`,
      `QRCODE ${qrX},76,M,4,A,0,"${tsplEsc(qrData)}"`,
      'PRINT 1,1',
      '',
    ];
    // Fix JS literal in line 10
    lines[10] = `TEXT 22,70,"3",0,1,1,"${tsplEsc(`${g.size || ''} ${g.material || ''}`).slice(0, 22)}"`;
    return lines.join('\r\n');
  }

  function buildEscPosTestReceipt(printerName) {
    const enc = new TextEncoder();
    const parts = [
      new Uint8Array([0x1b, 0x40, 0x1b, 0x61, 0x01, 0x1b, 0x45, 0x01]),
      enc.encode('SOFTCREATION SPGS\nRECEIPT PRINTER TEST\n'),
      new Uint8Array([0x1b, 0x45, 0x00, 0x1b, 0x61, 0x00]),
      enc.encode('------------------------------------------------\n'),
      enc.encode(`Printer: ${tsplEsc(printerName)}\n`),
      enc.encode(`Date:    ${tsplEsc(new Date().toLocaleString())}\n`),
      enc.encode('Status:  Windows Direct ESC/POS Connected OK\n'),
      enc.encode('------------------------------------------------\n\n\n'),
      new Uint8Array([0x1d, 0x56, 0x42, 0x00]),
    ];
    const total = parts.reduce((n, p) => n + p.length, 0);
    const out = new Uint8Array(total);
    let pos = 0;
    parts.forEach((p) => { out.set(p, pos); pos += p.length; });
    return out;
  }

  async function sendTspl(tsplText, docName) {
    const cfg = loadCfg();
    if (!hasDesktopPrinter()) throw new Error('Direct TSPL printing requires the Windows SPGS (.exe) app.');
    if (!cfg.labelPrinter) throw new Error('No TSPL label printer selected. Open Printers tab to connect one.');
    return window.SpgsDesktopPrinter.sendRawBase64(cfg.labelPrinter, textToBase64(tsplText), docName || 'SPGS TSPL Label');
  }

  async function sendEscPos(bytes, docName) {
    const cfg = loadCfg();
    if (!hasDesktopPrinter()) throw new Error('Direct receipt printing requires the Windows SPGS (.exe) app.');
    if (!cfg.receiptPrinter) throw new Error('No receipt printer selected. Open Printers tab to connect one.');
    return window.SpgsDesktopPrinter.sendRawBase64(cfg.receiptPrinter, bytesToBase64(bytes), docName || 'SPGS Receipt');
  }

  window.spgsDesktopPrinterApi = {
    isAvailable: hasDesktopPrinter,
    getConfig: loadCfg,
    saveConfig: saveCfg,
    sendTspl,
    sendEscPos,
  };

  /* -------------------------------------------------------------------------
   * 1. Render Windows Direct Printer Selector inside Printers Tab (#printerTabUsbV1124)
   * ------------------------------------------------------------------------- */
  async function renderDesktopPrintersUi() {
    if (!hasDesktopPrinter()) return;
    const usbPane = document.getElementById('printerTabUsbV1124');
    if (!usbPane) return;

    const cfg = loadCfg();
    let printers = [];
    try {
      printers = await window.SpgsDesktopPrinter.listPrinters();
    } catch (e) {
      usbPane.innerHTML = `<div class="notice">Failed to read Windows printers: ${escH(e?.message || e)}</div>`;
      return;
    }

    const optsHtml = (selected) =>
      `<option value="">-- Not Connected / Select Windows Printer --</option>` +
      printers
        .map((p) => {
          const sel = p.name === selected ? 'selected' : '';
          return `<option value="${escH(p.name)}" ${sel}>${escH(p.displayName || p.name)}${p.isDefault ? ' (Default)' : ''}</option>`;
        })
        .join('');

    usbPane.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:12px;flex-wrap:wrap">
        <div>
          <b>Windows Direct USB Printers</b>
          <div class="small">${printers.length} Windows printer${printers.length === 1 ? '' : 's'} detected • Direct RAW TSPL &amp; ESC/POS (no PrintBridge needed)</div>
        </div>
        <button id="spgsWinPrtRefresh" class="btn ghost sm" type="button">↻ Refresh Printers</button>
      </div>

      <div id="spgsWinPrtMsg" style="margin-bottom:10px"></div>

      <!-- TSPL Label Printer Card -->
      <div style="border:1.5px solid ${cfg.labelPrinter ? '#087f83' : '#cbd5e1'};border-radius:12px;padding:14px;margin-bottom:14px;background:${cfg.labelPrinter ? 'rgba(8,127,131,.05)' : 'transparent'}">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;gap:8px;flex-wrap:wrap">
          <div>
            <b style="font-size:14px">🏷️ Label Printer (TSPL Direct)</b>
            <div class="small">Used for Production Box Labels, Roll Labels, and JBR QR Labels</div>
          </div>
          <span class="tag" style="${cfg.labelPrinter ? 'background:#dcfce7;color:#15803d;font-weight:800' : ''}">${cfg.labelPrinter ? 'Connected' : 'Not Connected'}</span>
        </div>
        <div class="grid" style="gap:10px">
          <div class="field full">
            <label>Select Windows TSPL Label Printer</label>
            <select id="spgsWinLabelPrinterSel">${optsHtml(cfg.labelPrinter)}</select>
          </div>
          <div class="field">
            <label>Label Width (mm)</label>
            <input id="spgsWinLabelW" type="number" min="20" max="150" step="1" value="${cfg.labelWidthMm}">
          </div>
          <div class="field">
            <label>Label Height (mm)</label>
            <input id="spgsWinLabelH" type="number" min="15" max="200" step="1" value="${cfg.labelHeightMm}">
          </div>
          <div class="field">
            <label>Gap (mm)</label>
            <input id="spgsWinLabelGap" type="number" min="0" max="10" step="0.5" value="${cfg.labelGapMm}">
          </div>
          <div class="field">
            <label>Quick Size Preset</label>
            <select id="spgsWinLabelPreset">
              <option value="">Custom</option>
              <option value="75x50" ${cfg.labelWidthMm === 75 && cfg.labelHeightMm === 50 ? 'selected' : ''}>75 × 50 mm (Standard)</option>
              <option value="100x50" ${cfg.labelWidthMm === 100 && cfg.labelHeightMm === 50 ? 'selected' : ''}>100 × 50 mm</option>
              <option value="100x75" ${cfg.labelWidthMm === 100 && cfg.labelHeightMm === 75 ? 'selected' : ''}>100 × 75 mm</option>
              <option value="50x30" ${cfg.labelWidthMm === 50 && cfg.labelHeightMm === 30 ? 'selected' : ''}>50 × 30 mm</option>
            </select>
          </div>
        </div>
        <div class="actions" style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap">
          <button id="spgsWinLabelSave" class="btn primary sm" type="button">Connect / Save Label Printer</button>
          <button id="spgsWinLabelTest" class="btn navy sm" type="button" ${cfg.labelPrinter ? '' : 'disabled'}>Test TSPL Label</button>
          ${cfg.labelPrinter ? '<button id="spgsWinLabelDisc" class="btn red sm" type="button">Disconnect</button>' : ''}
        </div>
      </div>

      <!-- ESC/POS Receipt Printer Card -->
      <div style="border:1.5px solid ${cfg.receiptPrinter ? '#087f83' : '#cbd5e1'};border-radius:12px;padding:14px;background:${cfg.receiptPrinter ? 'rgba(8,127,131,.05)' : 'transparent'}">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;gap:8px;flex-wrap:wrap">
          <div>
            <b style="font-size:14px">🧾 Receipt Printer (ESC/POS Direct)</b>
            <div class="small">Used for Dispatch Receipts (80mm / 3-inch thermal receipt printer)</div>
          </div>
          <span class="tag" style="${cfg.receiptPrinter ? 'background:#dcfce7;color:#15803d;font-weight:800' : ''}">${cfg.receiptPrinter ? 'Connected' : 'Not Connected'}</span>
        </div>
        <div class="grid" style="gap:10px">
          <div class="field full">
            <label>Select Windows Receipt Printer</label>
            <select id="spgsWinReceiptPrinterSel">${optsHtml(cfg.receiptPrinter)}</select>
          </div>
        </div>
        <div class="actions" style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap">
          <button id="spgsWinReceiptSave" class="btn primary sm" type="button">Connect / Save Receipt Printer</button>
          <button id="spgsWinReceiptTest" class="btn navy sm" type="button" ${cfg.receiptPrinter ? '' : 'disabled'}>Test Receipt</button>
          ${cfg.receiptPrinter ? '<button id="spgsWinReceiptDisc" class="btn red sm" type="button">Disconnect</button>' : ''}
        </div>
      </div>`;

    const msgBox = usbPane.querySelector('#spgsWinPrtMsg');
    const setMsg = (txt, ok = true) => {
      if (!msgBox) return;
      msgBox.innerHTML = `<div style="padding:8px 12px;border-radius:8px;font-size:12px;font-weight:700;background:${ok ? '#dcfce7' : '#fee2e2'};color:${ok ? '#15803d' : '#b91c1c'}">${escH(txt)}</div>`;
    };

    usbPane.querySelector('#spgsWinPrtRefresh').onclick = () => renderDesktopPrintersUi();

    usbPane.querySelector('#spgsWinLabelPreset').onchange = (e) => {
      const val = String(e.target.value || '');
      if (!val.includes('x')) return;
      const [w, h] = val.split('x').map(Number);
      if (w > 0) usbPane.querySelector('#spgsWinLabelW').value = w;
      if (h > 0) usbPane.querySelector('#spgsWinLabelH').value = h;
    };

    usbPane.querySelector('#spgsWinLabelSave').onclick = () => {
      const name = usbPane.querySelector('#spgsWinLabelPrinterSel').value;
      const w = Number(usbPane.querySelector('#spgsWinLabelW').value || 75);
      const h = Number(usbPane.querySelector('#spgsWinLabelH').value || 50);
      const g = Number(usbPane.querySelector('#spgsWinLabelGap').value || 2);
      saveCfg({ labelPrinter: name, labelWidthMm: w, labelHeightMm: h, labelGapMm: g });
      renderDesktopPrintersUi().then(() => {
        const m = document.getElementById('spgsWinPrtMsg');
        if (m) m.innerHTML = `<div style="padding:8px 12px;border-radius:8px;font-size:12px;font-weight:700;background:#dcfce7;color:#15803d">${name ? `✅ Label Printer connected: ${escH(name)} (${w}×${h}mm TSPL)` : 'Label printer cleared.'}</div>`;
      });
    };

    const discLabel = usbPane.querySelector('#spgsWinLabelDisc');
    if (discLabel) {
      discLabel.onclick = () => {
        saveCfg({ labelPrinter: '' });
        renderDesktopPrintersUi();
      };
    }

    usbPane.querySelector('#spgsWinLabelTest').onclick = async (e) => {
      const btn = e.currentTarget;
      const cur = loadCfg();
      btn.disabled = true;
      btn.textContent = 'Printing...';
      try {
        await sendTspl(buildTsplTestLabel(cur), 'SPGS TSPL Test');
        setMsg(`✅ TSPL test label sent directly to ${cur.labelPrinter}`, true);
      } catch (err) {
        setMsg(`Test label failed: ${err?.message || err}`, false);
      } finally {
        btn.disabled = false;
        btn.textContent = 'Test TSPL Label';
      }
    };

    usbPane.querySelector('#spgsWinReceiptSave').onclick = () => {
      const name = usbPane.querySelector('#spgsWinReceiptPrinterSel').value;
      saveCfg({ receiptPrinter: name });
      renderDesktopPrintersUi().then(() => {
        const m = document.getElementById('spgsWinPrtMsg');
        if (m) m.innerHTML = `<div style="padding:8px 12px;border-radius:8px;font-size:12px;font-weight:700;background:#dcfce7;color:#15803d">${name ? `✅ Receipt Printer connected: ${escH(name)}` : 'Receipt printer cleared.'}</div>`;
      });
    };

    const discRec = usbPane.querySelector('#spgsWinReceiptDisc');
    if (discRec) {
      discRec.onclick = () => {
        saveCfg({ receiptPrinter: '' });
        renderDesktopPrintersUi();
      };
    }

    usbPane.querySelector('#spgsWinReceiptTest').onclick = async (e) => {
      const btn = e.currentTarget;
      const cur = loadCfg();
      btn.disabled = true;
      btn.textContent = 'Printing...';
      try {
        await sendEscPos(buildEscPosTestReceipt(cur.receiptPrinter), 'SPGS Receipt Test');
        setMsg(`✅ Test receipt sent directly to ${cur.receiptPrinter}`, true);
      } catch (err) {
        setMsg(`Test receipt failed: ${err?.message || err}`, false);
      } finally {
        btn.disabled = false;
        btn.textContent = 'Test Receipt';
      }
    };
  }

  /* -------------------------------------------------------------------------
   * 2. Hook Printers Modal, Receipt Print, Production Label Print & JBR Label Print
   * ------------------------------------------------------------------------- */
  function installHooks() {
    if (!hasDesktopPrinter()) return;
    updateHubDot();

    // Hook openPrinterHubV1124 so Printers modal immediately renders Windows selectors
    const origOpenHub = window.openPrinterHubV1124;
    if (typeof origOpenHub === 'function' && !origOpenHub.__spgsWinWrapped) {
      const wrapped = function () {
        const r = origOpenHub.apply(this, arguments);
        renderDesktopPrintersUi();
        return r;
      };
      wrapped.__spgsWinWrapped = true;
      window.openPrinterHubV1124 = wrapped;
    }

    // Hook Receipt Printer USB service so Dispatch Receipts print directly to selected Windows Receipt Printer
    const origGetUsb = window.getConnectedUsbPrinterV1126;
    window.getConnectedUsbPrinterV1126 = function () {
      const cfg = loadCfg();
      if (cfg.receiptPrinter) return { connected: true, windowsPrinter: cfg.receiptPrinter };
      return typeof origGetUsb === 'function' ? origGetUsb.apply(this, arguments) : null;
    };

    const origPrintUsb = window.printUsbBytesV1126;
    window.printUsbBytesV1126 = async function (bytes) {
      const cfg = loadCfg();
      if (cfg.receiptPrinter) {
        return sendEscPos(bytes, 'SoftCreation Dispatch Receipt');
      }
      if (typeof origPrintUsb === 'function') return origPrintUsb.apply(this, arguments);
      throw new Error('No receipt printer connected.');
    };

    // Hook Production Box / Roll Label modal open to display connected TSPL printer status
    const origOpenProdLabel = window.openProdOrderPrintModal;
    let lastProdLabelId = null;
    if (typeof origOpenProdLabel === 'function' && !origOpenProdLabel.__spgsWinWrapped) {
      const wrappedOpen = function (prodId) {
        lastProdLabelId = prodId;
        const r = origOpenProdLabel.apply(this, arguments);
        setTimeout(() => {
          const cfg = loadCfg();
          const meta = document.getElementById('prodOrderLabelMeta');
          if (!meta) return;
          let badge = document.getElementById('prodOrderTsplBadge');
          if (!badge) {
            badge = document.createElement('div');
            badge.id = 'prodOrderTsplBadge';
            badge.style.cssText = 'margin-top:4px;font-size:11.5px;font-weight:700;';
            meta.parentElement.appendChild(badge);
          }
          badge.innerHTML = cfg.labelPrinter
            ? `<span style="color:#15803d">🏷️ Direct TSPL Ready: ${escH(cfg.labelPrinter)} (${cfg.labelWidthMm}×${cfg.labelHeightMm}mm)</span>`
            : `<span style="color:#b45309">No TSPL Label Printer selected — <a href="#" onclick="event.preventDefault();openPrinterHubV1124()">Connect in Printers</a></span>`;
        }, 30);
        return r;
      };
      wrappedOpen.__spgsWinWrapped = true;
      window.openProdOrderPrintModal = wrappedOpen;
    }

    // Hook Production Box / Roll Label printing -> Direct TSPL when Label Printer is connected
    const origPrintProd = window.printProdOrderLabels;
    if (typeof origPrintProd === 'function' && !origPrintProd.__spgsWinWrapped) {
      const wrappedPrint = async function () {
        const cfg = loadCfg();
        if (!cfg.labelPrinter) {
          return origPrintProd.apply(this, arguments);
        }
        const job = (window.state?.productionRequests || []).find((x) => x.id === lastProdLabelId) || null;
        if (!job) return origPrintProd.apply(this, arguments);

        const type = document.querySelector('input[name="prodLabelTypeChoice"]:checked')?.value || 'box';
        const copies = Math.max(1, Number(document.getElementById('prodLabelCopies')?.value || 1));
        const boxRolls = Number(document.getElementById('prodLabelBoxRolls')?.value || 50);
        const rollPcs = Number(document.getElementById('prodLabelRollPcs')?.value || job.pcs || 1000);

        try {
          const tspl = buildTsplProdLabel({ type, job, boxRolls, rollPcs, copies, cfg });
          await sendTspl(tspl, `SPGS ${type.toUpperCase()} Label ${job.orderNo || ''}`);
          window.toast?.(`✅ Sent ${copies} ${type === 'box' ? 'Box' : 'Roll'} label(s) directly to ${cfg.labelPrinter} (TSPL)`);
        } catch (err) {
          console.error('TSPL prod label print failed:', err);
          window.toast?.(`TSPL print failed: ${err?.message || err}`);
        }
      };
      wrappedPrint.__spgsWinWrapped = true;
      window.printProdOrderLabels = wrappedPrint;
    }

    // Hook JBR Label printing -> Direct TSPL with QR code when Label Printer is connected
    const origPrintJbr = window.printJbrLabelV1055;
    if (typeof origPrintJbr === 'function' && !origPrintJbr.__spgsWinWrapped) {
      const wrappedJbr = async function (encodedKey, id) {
        const cfg = loadCfg();
        if (!cfg.labelPrinter) {
          return origPrintJbr.apply(this, arguments);
        }
        try {
          const decodedKey = decodeURIComponent(encodedKey || '');
          const groups = typeof window.productionProductGroupsV103 === 'function' ? window.productionProductGroupsV103() : [];
          const g = groups.find((x) => x.key === decodedKey);
          const stats = typeof window.jbrCloudStatsV1055 === 'function' ? await window.jbrCloudStatsV1055(decodedKey, true) : null;
          const row = (stats?.rows || []).find((x) => String(x.id) === String(id));
          if (!g || !row) return origPrintJbr.apply(this, arguments);

          const qrData = JSON.stringify({
            type: 'PRODUCT_JBR',
            dbId: row.id,
            code: row.code,
            product: `${g.size} | ${g.material} | ${g.layout} | ${g.pcs} pcs`,
            jbrWidthMm: row.jbrWidth,
            jbrLengthM: row.jbrLengthM,
            cut: row.actualCutRolls,
          });
          const tspl = buildTsplJbrLabel({ g, row, qrData, cfg });
          await sendTspl(tspl, `SPGS JBR ${row.code}`);
          window.toast?.(`✅ ${row.code} TSPL label sent directly to ${cfg.labelPrinter}`);
        } catch (err) {
          console.error('TSPL JBR label print failed:', err);
          window.toast?.(`TSPL JBR print failed: ${err?.message || err}`);
        }
      };
      wrappedJbr.__spgsWinWrapped = true;
      window.printJbrLabelV1055 = wrappedJbr;
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(installHooks, 150), { once: true });
  } else {
    setTimeout(installHooks, 150);
  }
})();
