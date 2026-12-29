(() => {
  "use strict";

  const menuToggle = document.querySelector(".menu-toggle");
  const menu = document.getElementById("site-menu");
  const toast = document.getElementById("toast");
  const term = document.getElementById("term-output");
  const steps = [...document.querySelectorAll(".demo-steps li")];
  const codeBlock = document.querySelector(".code code");
  const CODE_PUNCT = new Set(["(", ")", "{", "}", ";", ":", '"', "."]);

  const frames = [
    {
      step: 0,
      html: `<span class="ok">✦ SCRIPTDX AI</span>
Agent: Documentation Agent
Tools: 0

<span class="live">⟳ Analyzing repository</span>`,
    },
    {
      step: 1,
      html: `<span class="ok">✦ SCRIPTDX AI</span>
Agent: Documentation Agent
Tools: 1

<span class="ok">✓ Analyzing repository</span>
<span class="live">⟳ Calling tool: file_search</span>
<span class="dim">  query: auth</span>`,
    },
    {
      step: 1,
      html: `<span class="ok">✦ SCRIPTDX AI</span>
Agent: Documentation Agent
Tools: 1

<span class="ok">✓ Analyzing repository</span>
<span class="ok">✓ file_search</span>
<span class="dim">  12 files found</span>`,
    },
    {
      step: 2,
      html: `<span class="ok">✦ SCRIPTDX AI</span>
Agent: Documentation Agent
Tools: 1

<span class="ok">✓ Analyzing repository</span>
<span class="ok">✓ file_search</span>
<span class="dim">  12 files found</span>
<span class="ok">·</span> The README has no architecture section.`,
    },
    {
      step: 3,
      html: `<span class="ok">✦ SCRIPTDX AI</span>
Agent: Documentation Agent
Tools: 1

<span class="ok">✓ Analyzing repository</span>
<span class="ok">✓ file_search</span>
<span class="dim">  12 files found</span>
<span class="ok">·</span> The README has no architecture section.
Tokens: 2,040
<span class="dim">  input: 1,200</span>
<span class="dim">  output: 840</span>
<span class="ok">Cost: USD 0.0162</span>`,
    },
    {
      step: 4,
      html: `<span class="ok">✦ SCRIPTDX AI</span>
Agent: Documentation Agent
Tools: 1

<span class="ok">✓ Analyzing repository</span>
<span class="ok">✓ file_search</span>
<span class="dim">  12 files found</span>
<span class="ok">·</span> The README has no architecture section.
Tokens: 2,040
<span class="dim">  input: 1,200</span>
<span class="dim">  output: 840</span>
<span class="ok">Cost: USD 0.0162</span>
Score: includes 1.00`,
    },
  ];

  let frameIndex = 0;
  let timer = 0;
  let toastTimer = 0;

  function paintCodePunctuation(root) {
    if (!root) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);

    nodes.forEach((node) => {
      const text = node.nodeValue;
      if (![...text].some((char) => CODE_PUNCT.has(char))) return;

      const fragment = document.createDocumentFragment();
      let buffer = "";

      const flush = () => {
        if (!buffer) return;
        fragment.appendChild(document.createTextNode(buffer));
        buffer = "";
      };

      [...text].forEach((char) => {
        if (!CODE_PUNCT.has(char)) {
          buffer += char;
          return;
        }
        flush();
        const mark = document.createElement("span");
        mark.className = "tok-punc";
        mark.textContent = char;
        fragment.appendChild(mark);
      });

      flush();
      node.parentNode.replaceChild(fragment, node);
    });
  }

  function setMenu(open) {
    if (!menuToggle || !menu) return;
    menu.hidden = !open;
    menuToggle.setAttribute("aria-expanded", String(open));
  }

  function showToast(label) {
    if (!toast) return;
    toast.hidden = false;
    toast.textContent = label;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toast.hidden = true;
    }, 1400);
  }

  function copyWithField(value) {
    const field = document.createElement("textarea");
    field.value = value;
    field.setAttribute("readonly", "");
    field.style.position = "fixed";
    field.style.left = "-9999px";
    document.body.appendChild(field);
    field.select();
    const ok = document.execCommand("copy");
    field.remove();
    return ok;
  }

  async function copyText(value) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
        showToast("Copied");
        return;
      }
    } catch {
      // Clipboard API can be blocked; the field fallback covers that case.
    }
    showToast(copyWithField(value) ? "Copied" : "Copy failed");
  }

  function paintFrame(index) {
    if (!term) return;
    const frame = frames[index];
    term.innerHTML = frame.html;
    steps.forEach((item) => {
      item.classList.toggle("is-active", Number(item.dataset.step) === frame.step);
    });
  }

  function startDemo() {
    if (!term) return;
    paintFrame(frameIndex);
    window.clearInterval(timer);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      frameIndex = frames.length - 1;
      paintFrame(frameIndex);
      return;
    }
    timer = window.setInterval(() => {
      frameIndex = (frameIndex + 1) % frames.length;
      paintFrame(frameIndex);
    }, 1800);
  }

  const desktopMenu = window.matchMedia("(min-width: 641px)");

  menuToggle?.addEventListener("click", () => {
    if (desktopMenu.matches) return;
    setMenu(menu?.hidden !== false);
  });

  menu?.querySelectorAll("a").forEach((link) => {
    link.addEventListener("click", () => setMenu(false));
  });

  desktopMenu.addEventListener("change", () => {
    if (desktopMenu.matches) setMenu(false);
  });

  document.querySelectorAll("[data-copy]").forEach((button) => {
    button.addEventListener("click", () => {
      const value = button.getAttribute("data-copy");
      if (value) copyText(value);
    });
  });

  function jumpToStep(item) {
    const step = Number(item.dataset.step);
    const index = frames.findIndex((frame) => frame.step === step);
    if (index < 0) return;
    frameIndex = index;
    startDemo();
  }

  steps.forEach((item) => {
    item.addEventListener("click", () => jumpToStep(item));
    item.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        jumpToStep(item);
      }
    });
  });

  paintCodePunctuation(codeBlock);
  frameIndex = 0;
  startDemo();
})();
