// Tagline: a handwritten word is written in with a pen, then taped over from right to left
// with a strip of yellow tape, and the next word is written on the tape. Rinse and repeat.
// The words are traced from pen drawings: an ink outline, plus the pen's path split into
// strokes. Drawing those strokes into a mask uncovers the ink in the order it was written.
// Without JS (or with reduced motion) the first word simply stands there.

const scribble = document.querySelector(".scribble");

if (scribble && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    const SVG = "http://www.w3.org/2000/svg";
    const PEN_SPEED = 0.8; // traced units per millisecond
    const PEN_LIFT_MS = 20; // pause between strokes
    const HOLD_MS = 2600; // how long a written word stays
    const TAPE_MS = 750; // tape rolling over the word
    const TAPE_PAUSE_MS = 300; // pause on the fresh tape before writing

    const words = scribble.dataset.words.split(",").map((word) => word.trim());
    const layers = scribble.querySelector(".layers");
    const [, top, width, height] = scribble.getAttribute("viewBox").split(" ").map(Number);
    const ascent = -top;
    const descent = height - ascent;

    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const make = (tag, attributes = {}) => {
        const element = document.createElementNS(SVG, tag);
        for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
        return element;
    };
    let uid = 0;

    // ---------- the pen ----------

    // spot: where to write. On bare paper the word sits on the line next to "with"; on a strip
    // of tape it follows the strip's tilt and is centred on it, both ways.
    function placement(word, spot) {
        if (!spot) return "";
        const [w, a, d] = document.getElementById(`ink-${word}`).dataset.box.split(" ").map(Number);
        const dx = spot.cx - w / 2;
        const dy = spot.cy - (d - a) / 2;
        return `${spot.transform} translate(${dx.toFixed(1)} ${dy.toFixed(1)})`;
    }

    function write(word, spot) {
        const id = `pen-mask-${uid++}`;
        const mask = make("mask", {
            id,
            class: "pen",
            maskUnits: "userSpaceOnUse",
            x: -50,
            y: top - 50,
            width: width + 100,
            height: height + 100,
        });
        const strokes = [...document.getElementById(`pen-${word}`).children].map((path) => path.cloneNode());
        mask.append(...strokes);
        const group = make("g", { transform: placement(word, spot) });
        group.append(mask, make("use", { href: `#ink-${word}`, mask: `url(#${id})` }));
        layers.append(group);

        let delay = 0;
        const animations = strokes.map((path) => {
            const length = Math.max(path.getTotalLength(), 1);
            const duration = length / PEN_SPEED;
            path.style.strokeDasharray = `${length} ${length + 30}`;
            const animation = path.animate(
                [{ strokeDashoffset: length }, { strokeDashoffset: 0 }],
                { duration, delay, fill: "both", easing: "linear" },
            );
            delay += duration + PEN_LIFT_MS;
            return animation.finished;
        });
        return Promise.all(animations);
    }

    // ---------- the tape ----------

    // a straight strip with torn ends; every strip is torn and laid a little differently
    function tornEnd(x, y0, y1, direction) {
        const points = [];
        const teeth = 7;
        for (let i = 0; i <= teeth; i++) {
            const y = y0 + ((y1 - y0) * i) / teeth;
            const out = i % 2 === 0 ? 0 : 5 + Math.random() * 5;
            points.push(`${(x + direction * out + (Math.random() - 0.5) * 3).toFixed(1)} ${y.toFixed(1)}`);
        }
        return points;
    }

    let lean = Math.random() < 0.5 ? 1 : -1;

    function tape() {
        const y0 = -ascent - 12;
        const y1 = descent + 12;
        // each strip leans the other way from the one before, so the strip below shows its edge
        lean = -lean;
        const left = -14 - Math.random() * 22;
        const right = width + 14 + Math.random() * 22;
        const tilt = lean * (1 + Math.random() * 1.3);
        const shift = lean * (3 + Math.random() * 5);

        const transform = `translate(0 ${shift.toFixed(1)}) rotate(${tilt.toFixed(2)} ${width / 2} 0)`;
        const group = make("g", { class: "tape", transform });
        const spot = { transform, cx: (left + right) / 2, cy: (y0 + y1) / 2 };
        const body = make("path", { class: "tape-body" });
        const sheen = make("path", { class: "tape-sheen" });
        const edge = make("path", { class: "tape-edge" });
        const roll = make("rect", { class: "tape-roll", y: y0, height: y1 - y0, width: 14 });
        group.append(body, sheen, edge, roll);
        layers.append(group);

        const rightEnd = tornEnd(right, y0, y1, 1);
        const leftEnd = tornEnd(left, y1, y0, -1);
        const shape = (x, done) => {
            const end = done ? leftEnd : [`${x} ${y1}`, `${x} ${y0}`];
            const d = `M${x} ${y0}L${rightEnd.join("L")}L${end.join("L")}Z`;
            body.setAttribute("d", d);
            sheen.setAttribute("d", d);
            edge.setAttribute("d", d);
            roll.setAttribute("x", x);
        };

        // the strip unrolls from the right edge to the left
        return new Promise((resolve) => {
            const start = performance.now();
            function frame(now) {
                const p = Math.min((now - start) / TAPE_MS, 1);
                const eased = 1 - Math.pow(1 - p, 3);
                shape(right - (right - left) * eased, false);
                if (p < 1) return requestAnimationFrame(frame);
                shape(left, true);
                roll.remove();
                resolve({ group, spot });
            }
            requestAnimationFrame(frame);
        });
    }

    // keep the stack small: once a new strip is down, everything under the strip before it is hidden
    function tidy(latestTape) {
        const tapes = [...layers.querySelectorAll(".tape")];
        const keepFrom = tapes[tapes.indexOf(latestTape.group) - 1];
        if (!keepFrom) return;
        while (layers.firstChild !== keepFrom) layers.firstChild.remove();
    }

    async function run() {
        layers.replaceChildren();
        let index = 0;
        await wait(400);
        await write(words[index]);
        while (true) {
            await wait(HOLD_MS);
            const strip = await tape();
            tidy(strip);
            await wait(TAPE_PAUSE_MS);
            index = (index + 1) % words.length;
            await write(words[index], strip.spot);
        }
    }

    run();
}
