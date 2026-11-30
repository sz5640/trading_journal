/* Small, dependency-free SVG chart builders: a line chart (equity curve)
 * and a bar chart (win rate by hour). Both follow the same conventions:
 * thin marks, hairline solid gridlines, a sparing direct label, and a
 * hover/focus tooltip that never gates a value that isn't shown elsewhere. */

const Charts = (() => {
  const SVG_NS = "http://www.w3.org/2000/svg";

  function el(tag, attrs = {}) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v !== undefined && v !== null) node.setAttribute(k, v);
    }
    return node;
  }

  function emptyState(container, message) {
    container.innerHTML = "";
    const div = document.createElement("div");
    div.className = "chart-empty";
    div.textContent = message;
    container.appendChild(div);
  }

  function ensureTooltip(container) {
    const tip = document.createElement("div");
    tip.className = "viz-tooltip";
    container.appendChild(tip);
    return tip;
  }

  function showTooltip(tip, x, y, valueText, labelText) {
    tip.innerHTML = "";
    const val = document.createElement("div");
    val.className = "viz-tooltip__value";
    val.textContent = valueText;
    const lab = document.createElement("div");
    lab.className = "viz-tooltip__label";
    lab.textContent = labelText;
    tip.appendChild(val);
    tip.appendChild(lab);
    tip.style.left = `${x}px`;
    tip.style.top = `${y - 12}px`;
    tip.classList.add("is-visible");
  }

  function hideTooltip(tip) {
    tip.classList.remove("is-visible");
  }

  function svgToContainerPos(svg, container, svgX, svgY) {
    const svgRect = svg.getBoundingClientRect();
    const containerRect = container.getBoundingClientRect();
    const vb = svg.viewBox.baseVal;
    return {
      x: svgRect.left - containerRect.left + (svgX / vb.width) * svgRect.width,
      y: svgRect.top - containerRect.top + (svgY / vb.height) * svgRect.height,
    };
  }

  function pointerToSvg(svg, clientX, clientY) {
    const rect = svg.getBoundingClientRect();
    const vb = svg.viewBox.baseVal;
    return {
      x: ((clientX - rect.left) / rect.width) * vb.width + vb.x,
      y: ((clientY - rect.top) / rect.height) * vb.height + vb.y,
    };
  }

  function niceTicks(min, max, count = 4) {
    if (min === max) { min -= 1; max += 1; }
    const step = (max - min) / (count - 1);
    return Array.from({ length: count }, (_, i) => min + step * i);
  }

  /** points: [{date, balance}] (already chronological). */
  function lineChart(container, points, opts = {}) {
    const {
      formatValue = (v) => v.toFixed(2),
      formatLabel = (l) => l,
      height = 220,
    } = opts;

    if (!points || points.length === 0) {
      emptyState(container, "No trades in this period yet.");
      return;
    }

    container.innerHTML = "";
    const width = 560;
    const padL = 54, padR = 16, padT = 16, padB = 28;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    const values = points.map((p) => p.balance);
    let min = Math.min(...values);
    let max = Math.max(...values);
    if (min === max) {
      const bump = Math.max(1, Math.abs(min) * 0.05);
      min -= bump; max += bump;
    }
    const pad = (max - min) * 0.08;
    min -= pad; max += pad;

    const lastIdx = points.length - 1;
    const x = (i) => padL + (lastIdx === 0 ? plotW / 2 : (i / lastIdx) * plotW);
    const y = (v) => padT + plotH - ((v - min) / (max - min)) * plotH;

    const svg = el("svg", {
      viewBox: `0 0 ${width} ${height}`,
      class: "viz-svg",
      role: "img",
      "aria-label": opts.ariaLabel || "Equity curve line chart",
      tabindex: "0",
    });

    niceTicks(min, max, 4).forEach((t) => {
      const ty = y(t);
      svg.appendChild(el("line", { x1: padL, x2: width - padR, y1: ty, y2: ty, class: "viz-gridline" }));
      const label = el("text", { x: padL - 8, y: ty + 3, class: "viz-axis-label", "text-anchor": "end" });
      label.textContent = formatValue(t);
      svg.appendChild(label);
    });

    const xIdxs = points.length > 1 ? [0, lastIdx] : [0];
    if (points.length > 4) xIdxs.splice(1, 0, Math.floor(lastIdx / 2));
    xIdxs.forEach((i) => {
      const label = el("text", {
        x: x(i), y: height - 8, class: "viz-axis-label",
        "text-anchor": i === 0 ? "start" : i === lastIdx ? "end" : "middle",
      });
      label.textContent = formatLabel(points[i].date);
      svg.appendChild(label);
    });

    if (points.length > 1) {
      const linePts = points.map((p, i) => `${x(i)} ${y(p.balance)}`);
      const areaD = `M ${linePts[0]} L ${linePts.slice(1).join(" L ")} L ${x(lastIdx)} ${padT + plotH} L ${x(0)} ${padT + plotH} Z`;
      svg.appendChild(el("path", { d: areaD, class: "viz-area" }));
      svg.appendChild(el("path", { d: `M ${linePts.join(" L ")}`, class: "viz-line" }));
    }

    // endpoint marker + direct label (label the endpoint, not every point)
    svg.appendChild(el("circle", { cx: x(lastIdx), cy: y(points[lastIdx].balance), r: 4, class: "viz-dot" }));
    const endLabel = el("text", {
      x: x(lastIdx) - 6, y: y(points[lastIdx].balance) - 10,
      class: "viz-value-label", "text-anchor": "end",
    });
    endLabel.textContent = formatValue(points[lastIdx].balance);
    svg.appendChild(endLabel);

    // crosshair + hover dot, hidden until interaction
    const crosshair = el("line", { x1: 0, x2: 0, y1: padT, y2: padT + plotH, class: "viz-crosshair", opacity: 0 });
    const hoverDot = el("circle", { r: 5, class: "viz-dot", opacity: 0 });
    const hit = el("rect", { x: padL, y: padT, width: plotW, height: plotH, class: "viz-hit" });
    svg.appendChild(crosshair);
    svg.appendChild(hoverDot);
    svg.appendChild(hit);

    container.appendChild(svg);
    const tip = ensureTooltip(container);

    function focusIndex(i) {
      i = Math.max(0, Math.min(lastIdx, i));
      const px = x(i), py = y(points[i].balance);
      crosshair.setAttribute("x1", px);
      crosshair.setAttribute("x2", px);
      crosshair.setAttribute("opacity", 1);
      hoverDot.setAttribute("cx", px);
      hoverDot.setAttribute("cy", py);
      hoverDot.setAttribute("opacity", 1);
      const pos = svgToContainerPos(svg, container, px, py);
      showTooltip(tip, pos.x, pos.y, formatValue(points[i].balance), formatLabel(points[i].date));
      return i;
    }
    function clearFocus() {
      crosshair.setAttribute("opacity", 0);
      hoverDot.setAttribute("opacity", 0);
      hideTooltip(tip);
    }

    hit.addEventListener("pointermove", (e) => {
      const p = pointerToSvg(svg, e.clientX, e.clientY);
      const ratio = lastIdx === 0 ? 0 : (p.x - padL) / plotW;
      focusIndex(Math.round(ratio * lastIdx));
    });
    hit.addEventListener("pointerleave", clearFocus);

    let kbIndex = lastIdx;
    svg.addEventListener("keydown", (e) => {
      if (e.key === "ArrowLeft") { kbIndex = Math.max(0, kbIndex - 1); focusIndex(kbIndex); e.preventDefault(); }
      else if (e.key === "ArrowRight") { kbIndex = Math.min(lastIdx, kbIndex + 1); focusIndex(kbIndex); e.preventDefault(); }
    });
    svg.addEventListener("blur", clearFocus);
  }

  /** bars: [{hour, win_rate, count}] */
  function barChart(container, bars, opts = {}) {
    const {
      formatValue = (v) => `${Math.round(v)}%`,
      formatLabel = (l) => l,
      height = 220,
    } = opts;

    if (!bars || bars.length === 0) {
      emptyState(container, "No decisive trades in this period yet.");
      return;
    }

    container.innerHTML = "";
    const width = 560;
    const padL = 40, padR = 12, padT = 22, padB = 30;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    const baseline = padT + plotH;

    const n = bars.length;
    const bandW = plotW / n;
    const barW = Math.min(24, bandW * 0.55);
    const y = (v) => padT + plotH - (Math.max(0, Math.min(100, v)) / 100) * plotH;

    const svg = el("svg", {
      viewBox: `0 0 ${width} ${height}`,
      class: "viz-svg",
      role: "img",
      "aria-label": opts.ariaLabel || "Win rate by hour bar chart",
    });

    [0, 50, 100].forEach((t) => {
      const ty = y(t);
      const cls = t === 50 ? "viz-gridline viz-gridline--mid" : "viz-gridline";
      svg.appendChild(el("line", { x1: padL, x2: width - padR, y1: ty, y2: ty, class: cls }));
      const label = el("text", { x: padL - 8, y: ty + 3, class: "viz-axis-label", "text-anchor": "end" });
      label.textContent = `${t}%`;
      svg.appendChild(label);
    });

    const tip = ensureTooltip(container);

    bars.forEach((bar, i) => {
      const cx = padL + bandW * i + bandW / 2;
      const barTop = y(bar.win_rate);
      const barH = Math.max(1, baseline - barTop);
      const r = Math.min(4, barW / 2);

      const rect = el("rect", {
        x: cx - barW / 2, y: barTop, width: barW, height: barH, rx: r, ry: r, class: "viz-bar",
      });
      const valueLabel = el("text", { x: cx, y: barTop - 6, class: "viz-value-label", "text-anchor": "middle" });
      valueLabel.textContent = formatValue(bar.win_rate);
      const xLabel = el("text", { x: cx, y: height - 8, class: "viz-axis-label", "text-anchor": "middle" });
      xLabel.textContent = formatLabel(bar.hour);
      const hit = el("rect", {
        x: padL + bandW * i, y: padT, width: bandW, height: plotH, class: "viz-hit", tabindex: "0",
      });

      svg.appendChild(rect);
      svg.appendChild(valueLabel);
      svg.appendChild(xLabel);
      svg.appendChild(hit);

      function activate() {
        rect.classList.add("is-hovered");
        const pos = svgToContainerPos(svg, container, cx, barTop);
        showTooltip(
          tip, pos.x, pos.y,
          `${formatValue(bar.win_rate)} win rate`,
          `${formatLabel(bar.hour)} · ${bar.count} decisive trade${bar.count === 1 ? "" : "s"}`
        );
      }
      function deactivate() {
        rect.classList.remove("is-hovered");
        hideTooltip(tip);
      }
      hit.addEventListener("pointerenter", activate);
      hit.addEventListener("pointermove", activate);
      hit.addEventListener("pointerleave", deactivate);
      hit.addEventListener("focus", activate);
      hit.addEventListener("blur", deactivate);
    });

    container.appendChild(svg);
  }

  /** Left corners rounded, right corners square -- for a bar that grows
   * leftward from a shared center line it should touch flush against. */
  function roundedRectLeft(x, y, w, h, r) {
    r = Math.min(r, w, h / 2);
    return `M ${x + r} ${y} H ${x + w} V ${y + h} H ${x + r} `
      + `A ${r} ${r} 0 0 1 ${x} ${y + h - r} V ${y + r} `
      + `A ${r} ${r} 0 0 1 ${x + r} ${y} Z`;
  }

  /** Right corners rounded, left corners square -- mirror of the above, for
   * a bar that grows rightward from a shared center line. */
  function roundedRectRight(x, y, w, h, r) {
    r = Math.min(r, w, h / 2);
    return `M ${x} ${y} H ${x + w - r} `
      + `A ${r} ${r} 0 0 1 ${x + w} ${y + r} V ${y + h - r} `
      + `A ${r} ${r} 0 0 1 ${x + w - r} ${y + h} H ${x} Z`;
  }

  /** Average win vs. average loss, as two horizontal bars that grow out from
   * a shared center line and touch at it -- green (avg win) to the left, red
   * (avg loss) to the right. data: {avgGain, avgLoss, winCount, lossCount};
   * avgLoss is signed (negative) or null; avgGain is null with no wins. */
  function gainLossBarChart(container, data, opts = {}) {
    const { formatValue = (v) => `$${Math.abs(v).toFixed(2)}`, height = 190 } = opts;
    const hasGain = data && data.avgGain !== null && data.avgGain !== undefined;
    const hasLoss = data && data.avgLoss !== null && data.avgLoss !== undefined;

    if (!hasGain && !hasLoss) {
      emptyState(container, "No wins or losses to average in this period.");
      return;
    }

    container.innerHTML = "";
    const width = 640;
    const padX = 24, padT = 40, padB = 34;
    const half = (width - padX * 2) / 2;
    const centerX = width / 2;
    const barThickness = Math.min(64, height - padT - padB);
    const barY = padT + (height - padT - padB - barThickness) / 2;
    const baseline = { top: barY - 10, bottom: barY + barThickness + 10 };

    const gainMag = hasGain ? data.avgGain : 0;
    const lossMag = hasLoss ? Math.abs(data.avgLoss) : 0;
    const domainMax = Math.max(gainMag, lossMag, 0.01);
    const scale = half / domainMax;
    const gainLen = hasGain ? Math.max(2, gainMag * scale) : 0;
    const lossLen = hasLoss ? Math.max(2, lossMag * scale) : 0;

    const svg = el("svg", {
      viewBox: `0 0 ${width} ${height}`,
      class: "viz-svg",
      role: "img",
      "aria-label": opts.ariaLabel || "Average win versus average loss bar chart",
    });

    svg.appendChild(el("line", {
      x1: centerX, x2: centerX, y1: baseline.top, y2: baseline.bottom, class: "viz-gridline viz-gridline--mid",
    }));

    const tip = ensureTooltip(container);
    const sides = [
      {
        key: "gain", has: hasGain, len: gainLen, cls: "viz-bar--pos",
        labelX: centerX - half / 2, labelAnchor: "middle",
        valueX: centerX - gainLen - 8, valueAnchor: "end",
        valueText: hasGain ? formatValue(data.avgGain) : "—",
        tipLabel: `${data.winCount || 0} winning trade${data.winCount === 1 ? "" : "s"}`,
        hitX: padX,
      },
      {
        key: "loss", has: hasLoss, len: lossLen, cls: "viz-bar--neg",
        labelX: centerX + half / 2, labelAnchor: "middle",
        valueX: centerX + lossLen + 8, valueAnchor: "start",
        valueText: hasLoss ? formatValue(data.avgLoss) : "—",
        tipLabel: `${data.lossCount || 0} losing trade${data.lossCount === 1 ? "" : "s"}`,
        hitX: centerX,
      },
    ];

    sides.forEach((side) => {
      if (side.len > 0.5) {
        const d = side.key === "gain"
          ? roundedRectLeft(centerX - side.len, barY, side.len, barThickness, 4)
          : roundedRectRight(centerX, barY, side.len, barThickness, 4);
        const rect = el("path", { d, class: `viz-bar ${side.cls}` });
        svg.appendChild(rect);

        const hit = el("rect", { x: side.hitX, y: padT, width: half, height: height - padT - padB, class: "viz-hit", tabindex: "0" });
        svg.appendChild(hit);
        function activate() {
          rect.classList.add("is-hovered");
          const midX = side.key === "gain" ? centerX - side.len / 2 : centerX + side.len / 2;
          const pos = svgToContainerPos(svg, container, midX, barY);
          showTooltip(tip, pos.x, pos.y, side.valueText, side.tipLabel);
        }
        function deactivate() {
          rect.classList.remove("is-hovered");
          hideTooltip(tip);
        }
        hit.addEventListener("pointerenter", activate);
        hit.addEventListener("pointermove", activate);
        hit.addEventListener("pointerleave", deactivate);
        hit.addEventListener("focus", activate);
        hit.addEventListener("blur", deactivate);
      }

      const valueLabel = el("text", { x: side.valueX, y: barY + barThickness / 2 + 4, class: "viz-value-label", "text-anchor": side.valueAnchor });
      valueLabel.textContent = side.valueText;
      svg.appendChild(valueLabel);

      const catLabel = el("text", { x: side.labelX, y: height - 12, class: "viz-axis-label", "text-anchor": side.labelAnchor });
      catLabel.textContent = side.key === "gain" ? "Avg Win" : "Avg Loss";
      svg.appendChild(catLabel);
    });

    container.appendChild(svg);
  }

  return { lineChart, barChart, gainLossBarChart };
})();
