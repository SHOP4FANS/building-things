// Notebook: the pages lie stacked like a notepad bound at the top.
// One scroll step (wheel, swipe, keys or the ↑/↓ links) turns one page. A turn slices the
// page into thin strips, each hinged on the strip above, and curls them up over the top edge:
// the bottom edge leads, the binding follows, so the sheet bends like paper.

const pages = [...document.querySelectorAll(".page")];
const notebook = document.querySelector(".notebook");
const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const TURN_MS = 1400; // one page turn
const STRIPS = 36; // more strips, smoother bend
const LAG = 0.45; // how far the bottom edge leads the binding: the amount of bend

let current = 0;
let busy = false;

// first page on top of the stack
pages.forEach((page, i) => (page.style.zIndex = pages.length - i));

function show(index) {
    current = index;
    pages.forEach((page, i) => {
        page.classList.toggle("is-flipped", i < index);
        page.inert = i !== index;
        page.style.removeProperty("--shade");
    });
}

// ---------- the turning sheet ----------

// A frozen copy of the page: running CSS animations are stopped where they are.
function snapshot(page) {
    const copy = page.cloneNode(true);
    const from = [page, ...page.querySelectorAll("*")];
    const to = [copy, ...copy.querySelectorAll("*")];
    from.forEach((el, i) => {
        const style = getComputedStyle(el);
        to[i].removeAttribute("id");
        if (style.animationName !== "none") {
            to[i].style.animation = "none";
            to[i].style.transform = style.transform;
        }
    });
    copy.classList.remove("is-flipped");
    copy.inert = false;
    copy.style.zIndex = "";
    copy.style.height = `${page.offsetHeight}px`;
    return copy;
}

function buildFlipper(page) {
    const height = page.offsetHeight;
    const stripHeight = height / STRIPS;
    const flipper = document.createElement("div");
    flipper.className = "flipper";
    flipper.setAttribute("aria-hidden", "true");

    const strips = [];
    let parent = flipper;
    for (let k = 0; k < STRIPS; k++) {
        const strip = document.createElement("div");
        strip.className = "flip-strip";
        strip.style.top = k === 0 ? "0" : `${stripHeight}px`;
        strip.style.height = `${stripHeight}px`;

        const face = document.createElement("div");
        face.className = "flip-face";
        const copy = snapshot(page);
        copy.style.transform = `translateY(${-k * stripHeight}px)`;
        const faceLight = document.createElement("div");
        faceLight.className = "flip-light";
        face.append(copy, faceLight);

        const back = document.createElement("div");
        back.className = "flip-back";
        const backLight = document.createElement("div");
        backLight.className = "flip-light";
        back.append(backLight);

        strip.append(face, back);
        parent.append(strip);
        parent = strip;
        strips.push({ strip, faceLight, backLight });
    }
    notebook.append(flipper);
    return { flipper, strips };
}

const ease = (x) => 0.5 - Math.cos(Math.PI * x) / 2;
const clamp01 = (x) => Math.min(Math.max(x, 0), 1);

// t = 0: flat on the stack. t = 1: turned over the top.
function renderFlip({ strips }, t, below) {
    let previous = 0;
    strips.forEach(({ strip, faceLight, backLight }, k) => {
        const u = k / (STRIPS - 1); // 0 at the binding, 1 at the bottom edge
        const angle = 180 * ease(clamp01(t * (1 + LAG) - LAG * (1 - u)));
        strip.style.transform = `rotateX(${angle - previous}deg)`;
        previous = angle;
        // the sheet darkens as it turns away from the light, its back lightens as it comes round
        faceLight.style.setProperty("--light", (0.3 * Math.min(angle / 90, 1)).toFixed(3));
        backLight.style.setProperty("--light", (0.22 * clamp01((180 - angle) / 90)).toFixed(3));
    });
    if (below) below.style.setProperty("--shade", (1 - ease(t)).toFixed(3));
}

function animate(from, to, duration, frame) {
    return new Promise((resolve) => {
        const start = performance.now();
        function tick(now) {
            const p = clamp01((now - start) / duration);
            frame(from + (to - from) * p);
            if (p < 1) requestAnimationFrame(tick);
            else resolve();
        }
        requestAnimationFrame(tick);
    });
}

async function turn(direction, duration = TURN_MS) {
    const next = current + direction;
    if (next < 0 || next >= pages.length) return;

    if (calm) {
        show(next);
        return;
    }

    // forward: the current page lifts away. back: the previous page comes down again.
    const sheet = pages[direction > 0 ? current : next];
    const below = pages[direction > 0 ? next : current];
    const flip = buildFlipper(sheet);
    sheet.classList.add("is-flipped");
    below.inert = true;
    renderFlip(flip, direction > 0 ? 0 : 1, below);

    await animate(direction > 0 ? 0 : 1, direction > 0 ? 1 : 0, duration, (t) =>
        renderFlip(flip, t, below),
    );

    flip.flipper.remove();
    show(next);
}

async function goTo(target) {
    // never ask for a page that doesn't exist (scrolling past the first or last page)
    const index = Math.min(Math.max(target, 0), pages.length - 1);
    if (busy || index === current) return;
    busy = true;
    try {
        const steps = Math.abs(index - current);
        const duration = steps > 1 ? TURN_MS * 0.55 : TURN_MS;
        for (let i = 0; i < steps; i++) await turn(Math.sign(index - current), duration);
        history.replaceState(null, "", current === 0 ? location.pathname : `#${pages[current].id}`);
    } catch (error) {
        // if a turn ever fails, drop the half-built sheet and land on the target page
        notebook.querySelectorAll(".flipper").forEach((flipper) => flipper.remove());
        show(index);
        console.error(error);
    } finally {
        busy = false;
        quietUntilPause = true;
        quietSince = performance.now();
    }
}

// ---------- input ----------

// Scroll indicator: while you scroll, the ring around ↓ (or ↑) fills up. A full ring turns
// the page; stop early and it drains away again.
const WHEEL_TO_TURN = 100; // wheel distance for one turn (about one mouse-wheel notch)
const SWIPE_TO_TURN = 70; // finger distance in px for one turn

function setPull(amount, resting = false) {
    pages.forEach((page, i) =>
        page.querySelectorAll(".next, .prev").forEach((link) => {
            const forward = link.classList.contains("next");
            const value = i === current && (forward ? amount > 0 : amount < 0) ? Math.abs(amount) : 0;
            link.classList.toggle("is-resting", resting);
            link.style.setProperty("--pull", Math.min(value, 1).toFixed(3));
        }),
    );
}

function release(direction) {
    setPull(0, true);
    if (direction) goTo(current + direction);
}

// Wheel and trackpad: one gesture turns one page. After a turn, the wheel has to rest for a
// moment first, so trackpad momentum doesn't turn a second page.
let wheelSum = 0;
let lastWheel = 0;
let quietUntilPause = false;
let quietSince = 0;
let drainTimer;

window.addEventListener(
    "wheel",
    (event) => {
        const now = performance.now();
        const gap = now - lastWheel;
        lastWheel = now;
        if (busy) return;
        // the quiet period ends at a pause in the wheel, or after a second at most, so a long
        // momentum stream can never leave the page feeling stuck
        if (quietUntilPause) {
            if (gap < 200 && now - quietSince < 1000) return;
            quietUntilPause = false;
            wheelSum = 0;
        }
        const step = event.deltaMode === 1 ? event.deltaY * 33 : event.deltaY;
        if (gap > 300 || Math.sign(step) !== Math.sign(wheelSum)) wheelSum = 0;
        wheelSum += step;

        clearTimeout(drainTimer);
        if (Math.abs(wheelSum) >= WHEEL_TO_TURN) {
            const direction = Math.sign(wheelSum);
            wheelSum = 0;
            release(direction);
            return;
        }
        setPull(wheelSum / WHEEL_TO_TURN);
        drainTimer = setTimeout(() => {
            wheelSum = 0;
            release(0);
        }, 300);
    },
    { passive: true },
);

let touchY = null;
window.addEventListener("touchstart", (event) => (touchY = event.touches[0].clientY), { passive: true });
window.addEventListener(
    "touchmove",
    (event) => {
        if (touchY === null || busy) return;
        setPull((touchY - event.touches[0].clientY) / SWIPE_TO_TURN);
    },
    { passive: true },
);
window.addEventListener("touchend", (event) => {
    if (touchY === null) return;
    const dy = touchY - event.changedTouches[0].clientY;
    touchY = null;
    release(Math.abs(dy) >= SWIPE_TO_TURN && !busy ? Math.sign(dy) : 0);
});

window.addEventListener("keydown", (event) => {
    if (event.target.closest("input, textarea, select, button, [contenteditable]")) return;
    const keys = {
        ArrowDown: current + 1,
        PageDown: current + 1,
        " ": current + (event.shiftKey ? -1 : 1),
        ArrowUp: current - 1,
        PageUp: current - 1,
        Home: 0,
        End: pages.length - 1,
    };
    if (!(event.key in keys)) return;
    event.preventDefault();
    goTo(keys[event.key]);
});

document.addEventListener("click", (event) => {
    const link = event.target.closest('a[href^="#"]');
    if (!link) return;
    const index = pages.findIndex((page) => `#${page.id}` === link.getAttribute("href"));
    if (index === -1) return;
    event.preventDefault();
    goTo(index);
});

show(Math.max(pages.findIndex((page) => `#${page.id}` === location.hash), 0));
