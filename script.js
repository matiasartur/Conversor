/* =========================================================
   Conversor de moedas
   ========================================================= */

const $ = (selector) => document.querySelector(selector)

const amountInput = $("#amount-input")
const amountOutput = $("#amount-output")
const fromName = $("#from-name")
const toName = $("#to-name")
const fromPanel = $("#from-panel")
const toPanel = $("#to-panel")
const chipsEl = $(".chips")
const swapButton = $(".swap-button")
const copyButton = $(".copy-button")
const rateText = $(".rate-text")
const rateChange = $(".rate-main .change")
const rateUpdated = $(".rate-updated")
const statusPill = $(".status-pill")
const statusText = $(".status-text")
const marketList = $(".market-list")
const marketBase = $("#market-base")
const converterCard = $("#converter")

const flagUrl = (country) => `https://flagcdn.com/w80/${country}.png`

// Moedas disponíveis. "rate" é quanto vale 1 unidade em R$; esses valores
// são apenas reserva caso a API de cotações em tempo real não responda.
const currencies = {
    // Moedas tradicionais
    real: { group: "fiat", name: "Real brasileiro", code: "BRL", img: flagUrl("br"), rate: 1 },
    dolar: { group: "fiat", name: "Dólar americano", code: "USD", img: flagUrl("us"), rate: 5.70 },
    euro: { group: "fiat", name: "Euro", code: "EUR", img: flagUrl("eu"), rate: 6.17 },
    libra: { group: "fiat", name: "Libra esterlina", code: "GBP", img: flagUrl("gb"), rate: 7.40 },
    iene: { group: "fiat", name: "Iene japonês", code: "JPY", img: flagUrl("jp"), rate: 0.0355 },
    yuan: { group: "fiat", name: "Yuan chinês", code: "CNY", img: flagUrl("cn"), rate: 0.855 },
    franco: { group: "fiat", name: "Franco suíço", code: "CHF", img: flagUrl("ch"), rate: 6.68 },
    dolarCanadense: { group: "fiat", name: "Dólar canadense", code: "CAD", img: flagUrl("ca"), rate: 4.01 },
    dolarAustraliano: { group: "fiat", name: "Dólar australiano", code: "AUD", img: flagUrl("au"), rate: 3.75 },
    pesoArgentino: { group: "fiat", name: "Peso argentino", code: "ARS", img: flagUrl("ar"), rate: 0.0035 },
    pesoMexicano: { group: "fiat", name: "Peso mexicano", code: "MXN", img: flagUrl("mx"), rate: 0.288 },
    pesoChileno: { group: "fiat", name: "Peso chileno", code: "CLP", img: flagUrl("cl"), rate: 0.0055 },

    // Criptomoedas
    bitcoin: { group: "crypto", name: "Bitcoin", code: "BTC", symbol: "₿", img: "./assets/bitcoin 1.png", rate: 278000 },
    ethereum: { group: "crypto", name: "Ethereum", code: "ETH", symbol: "Ξ", img: "./assets/ethereum.svg", rate: 8640 }
}

const GROUPS = { fiat: "Moedas", crypto: "Criptomoedas" }

// O real é a base: cotação 1 e variação 0
for (const c of Object.values(currencies)) c.change = c.code === "BRL" ? 0 : null

const RATES_URL = "https://economia.awesomeapi.com.br/json/last/" +
    Object.values(currencies)
        .filter((c) => c.code !== "BRL")
        .map((c) => `${c.code}-BRL`)
        .join(",")
const REFRESH_MS = 60 * 1000

const state = {
    from: "real",
    to: "dolar",
    amount: 1000,
    status: "loading", // "loading" | "live" | "offline"
    updatedAt: null
}

let lastOutput = 0

/* ---------- Formatação ---------- */

const isCrypto = (key) => currencies[key].group === "crypto"

// Casas decimais do campo de valor (máscara)
const inputDecimals = (key) => (isCrypto(key) ? 4 : 2)

// Casas decimais padrão de cada moeda (ex.: iene e peso chileno não têm centavos)
function defaultDecimals(key) {
    if (isCrypto(key)) return 8
    return new Intl.NumberFormat("pt-BR", { style: "currency", currency: currencies[key].code })
        .resolvedOptions().maximumFractionDigits
}

const formatNumber = (value, min, max) =>
    value.toLocaleString("pt-BR", { minimumFractionDigits: min, maximumFractionDigits: max })

// Valor com símbolo da moeda (ex.: "US$ 1.234,56", "₿ 0,0123")
function formatMoney(value, key, min, max) {
    const c = currencies[key]
    if (min === undefined) {
        min = isCrypto(key) ? 2 : defaultDecimals(key)
        max = defaultDecimals(key)
    }
    if (c.group === "crypto") return `${c.symbol} ${formatNumber(value, min, max)}`
    return new Intl.NumberFormat("pt-BR", {
        style: "currency",
        currency: c.code,
        minimumFractionDigits: min,
        maximumFractionDigits: max
    }).format(value)
}

// Valor do resultado, sem símbolo (a moeda aparece no seletor ao lado)
function formatOutput(value, key) {
    const d = defaultDecimals(key)
    return isCrypto(key) ? formatNumber(value, 2, d) : formatNumber(value, d, d)
}

// Cotações: mais casas decimais quando o valor é pequeno
const rateDecimals = (value, key) => (isCrypto(key) ? 8 : value < 1 ? 4 : 2)

// Variação do par no dia a partir da variação de cada moeda frente ao real
function pairChange(a, b) {
    if (a.change === null || b.change === null || isNaN(a.change) || isNaN(b.change)) return null
    return ((1 + a.change / 100) / (1 + b.change / 100) - 1) * 100
}

function renderChange(el, change) {
    if (change === null || state.status !== "live") {
        el.className = "change"
        el.textContent = ""
        return
    }
    const up = change >= 0
    el.className = `change ${up ? "up" : "down"}`
    el.textContent = `${up ? "▲" : "▼"} ${formatNumber(Math.abs(change), 2, 2)}%`
}

/* ---------- Ajuste de fonte para valores longos ---------- */

const measureCtx = document.createElement("canvas").getContext("2d")

function fitFont(el, texts) {
    el.style.fontSize = ""
    const style = getComputedStyle(el)
    const maxSize = parseFloat(style.fontSize)
    const minSize = 16
    const available = el.clientWidth - 4
    let size = maxSize

    const widest = () => {
        measureCtx.font = `${style.fontWeight} ${size}px ${style.fontFamily}`
        return Math.max(...texts.map((t) => measureCtx.measureText(t).width))
    }

    while (size > minSize && widest() > available) size--
    el.style.fontSize = `${size}px`
}

/* ---------- Animações ---------- */

function replayAnimation(el, className) {
    el.classList.remove(className)
    void el.offsetWidth // força reflow para reiniciar a animação
    el.classList.add(className)
}

function animateValue(el, from, to, formatter, duration = 600) {
    const start = performance.now()
    cancelAnimationFrame(el._raf)
    fitFont(el, [formatter(from), formatter(to)])

    function frame(now) {
        const t = Math.min((now - start) / duration, 1)
        const eased = 1 - Math.pow(1 - t, 3)
        el.textContent = formatter(from + (to - from) * eased)
        if (t < 1) el._raf = requestAnimationFrame(frame)
    }

    el._raf = requestAnimationFrame(frame)
    replayAnimation(el, "pop")
}

/* ---------- Seletor de moeda (menu com busca) ---------- */

const normalize = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()

const ICON_CHEVRON = `<svg class="chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>`
const ICON_SEARCH = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>`

const flagTag = (key) => {
    const c = currencies[key]
    return `<img class="flag-img" src="${c.img}" alt="" data-code="${c.code}">`
}

const pickers = []

function createPicker(root, role) {
    root.innerHTML = `
        <button type="button" class="picker-btn" aria-haspopup="listbox" aria-expanded="false">
            <img class="flag-img" alt="">
            <span class="picker-code"></span>
            ${ICON_CHEVRON}
        </button>
        <div class="picker-panel" hidden>
            <div class="picker-search-wrap">
                ${ICON_SEARCH}
                <input class="picker-search" type="text" placeholder="Buscar moeda ou código" autocomplete="off">
            </div>
            <ul class="picker-list" role="listbox"></ul>
            <p class="picker-empty" hidden>Nenhuma moeda encontrada</p>
        </div>`

    const btn = root.querySelector(".picker-btn")
    const btnImg = btn.querySelector(".flag-img")
    const btnCode = btn.querySelector(".picker-code")
    const panel = root.querySelector(".picker-panel")
    const search = root.querySelector(".picker-search")
    const list = root.querySelector(".picker-list")
    const empty = root.querySelector(".picker-empty")
    const hostPanel = root.closest(".panel")

    btn.setAttribute("aria-label", role === "from" ? "Moeda de origem" : "Moeda de destino")

    // Monta a lista agrupada
    for (const [group, title] of Object.entries(GROUPS)) {
        const groupEl = document.createElement("li")
        groupEl.className = "picker-group"
        groupEl.dataset.group = group
        groupEl.setAttribute("role", "presentation")
        groupEl.textContent = title
        list.appendChild(groupEl)

        for (const [key, c] of Object.entries(currencies)) {
            if (c.group !== group) continue
            const li = document.createElement("li")
            li.className = "picker-option"
            li.setAttribute("role", "option")
            li.dataset.key = key
            li.dataset.group = group
            li.dataset.search = normalize(`${c.name} ${c.code}`)
            li.innerHTML = `${flagTag(key)}<span class="name">${c.name}</span><span class="code">${c.code}</span>`
            list.appendChild(li)
        }
    }

    const options = () => [...list.querySelectorAll(".picker-option:not([hidden])")]

    function setActive(option) {
        list.querySelectorAll(".picker-option.active").forEach((o) => o.classList.remove("active"))
        if (option) {
            option.classList.add("active")
            option.scrollIntoView({ block: "nearest" })
        }
    }

    function filter() {
        const term = normalize(search.value.trim())
        for (const li of list.querySelectorAll(".picker-option")) {
            li.hidden = term !== "" && !li.dataset.search.includes(term)
        }
        for (const g of list.querySelectorAll(".picker-group")) {
            g.hidden = !list.querySelector(`.picker-option[data-group="${g.dataset.group}"]:not([hidden])`)
        }
        const visible = options()
        empty.hidden = visible.length > 0
        setActive(visible[0])
    }

    function open() {
        pickers.forEach((p) => p !== picker && p.close())
        panel.hidden = false
        btn.setAttribute("aria-expanded", "true")
        hostPanel.classList.add("raised")
        search.value = ""
        filter()
        setActive(list.querySelector('[aria-selected="true"]'))
        search.focus()
    }

    function close(focusButton = false) {
        if (panel.hidden) return
        panel.hidden = true
        btn.setAttribute("aria-expanded", "false")
        hostPanel.classList.remove("raised")
        if (focusButton) btn.focus()
    }

    function choose(option) {
        if (!option) return
        close(true)
        setCurrency(role, option.dataset.key)
    }

    btn.addEventListener("click", () => (panel.hidden ? open() : close()))
    search.addEventListener("input", filter)

    search.addEventListener("keydown", (e) => {
        const visible = options()
        const current = visible.indexOf(list.querySelector(".picker-option.active"))

        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault()
            const step = e.key === "ArrowDown" ? 1 : -1
            setActive(visible[(current + step + visible.length) % visible.length])
        } else if (e.key === "Enter") {
            e.preventDefault()
            choose(visible[current] || visible[0])
        } else if (e.key === "Escape") {
            close(true)
        }
    })

    list.addEventListener("click", (e) => choose(e.target.closest(".picker-option")))
    list.addEventListener("mousemove", (e) => {
        const option = e.target.closest(".picker-option")
        if (option && !option.classList.contains("active")) setActive(option)
    })

    let currentKey = null

    function update(key) {
        const c = currencies[key]
        if (currentKey && currentKey !== key) replayAnimation(btnImg, "swap")
        currentKey = key
        btnImg.src = c.img
        btnImg.dataset.code = c.code
        btnImg.removeAttribute("data-fallback")
        btnCode.textContent = c.code
        btn.title = c.name
        for (const li of list.querySelectorAll(".picker-option")) {
            li.setAttribute("aria-selected", li.dataset.key === key ? "true" : "false")
        }
    }

    const picker = { root, role, open, close, update }
    pickers.push(picker)
    return picker
}

// Fecha os menus ao clicar fora
document.addEventListener("click", (e) => {
    pickers.forEach((p) => !p.root.contains(e.target) && p.close())
})

// Se uma bandeira não carregar (ex.: sem internet), mostra o código da moeda
document.addEventListener("error", (e) => {
    const img = e.target
    if (!(img instanceof HTMLImageElement) || !img.classList.contains("flag-img") || img.dataset.fallback) return
    img.dataset.fallback = "1"
    const code = img.dataset.code || "?"
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" fill="#8a51fc"/><text x="20" y="21" font-family="Arial" font-size="12" font-weight="700" fill="#fff" text-anchor="middle" dominant-baseline="middle">${code}</text></svg>`
    img.src = `data:image/svg+xml,${encodeURIComponent(svg)}`
}, true)

/* ---------- Renderização ---------- */

const fromPicker = createPicker($('.picker[data-role="from"]'), "from")
const toPicker = createPicker($('.picker[data-role="to"]'), "to")

const convert = () => (state.amount * currencies[state.from].rate) / currencies[state.to].rate

function renderInput() {
    const d = inputDecimals(state.from)
    amountInput.placeholder = formatNumber(0, d, d)
    amountInput.value = state.amount > 0 ? formatNumber(state.amount, d, d) : ""
    fitFont(amountInput, [amountInput.value || amountInput.placeholder])
}

function renderOutput(animate) {
    const value = state.amount > 0 ? convert() : 0
    const formatter = (v) => formatOutput(v, state.to)

    if (animate) {
        animateValue(amountOutput, lastOutput, value, formatter)
    } else {
        cancelAnimationFrame(amountOutput._raf)
        amountOutput.textContent = formatter(value)
        fitFont(amountOutput, [amountOutput.textContent])
    }
    lastOutput = value
}

function chipValues(key) {
    return isCrypto(key) ? [0.01, 0.1, 0.5, 1] : [100, 500, 1000, 5000]
}

function renderChips() {
    chipsEl.innerHTML = ""
    for (const value of chipValues(state.from)) {
        const chip = document.createElement("button")
        chip.type = "button"
        chip.className = "chip"
        chip.dataset.value = value
        chip.textContent = formatMoney(value, state.from, 0, isCrypto(state.from) ? 2 : 0)
        chip.classList.toggle("active", value === state.amount)
        chipsEl.appendChild(chip)
    }
}

function updateActiveChip() {
    for (const chip of chipsEl.children) {
        chip.classList.toggle("active", Number(chip.dataset.value) === state.amount)
    }
}

function renderRate() {
    const from = currencies[state.from]
    const to = currencies[state.to]
    const rate = from.rate / to.rate

    rateText.textContent = `1 ${from.code} = ${formatNumber(rate, 2, rateDecimals(rate, state.to))} ${to.code}`
    renderChange(rateChange, pairChange(from, to))

    if (state.status === "live") {
        const time = state.updatedAt.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
        rateUpdated.textContent = `Atualizado às ${time}`
    } else if (state.status === "offline") {
        rateUpdated.textContent = "Sem conexão · cotação de reserva"
    } else {
        rateUpdated.textContent = "Buscando cotações…"
    }
}

function renderStatus() {
    statusPill.className = `status-pill ${state.status}`
    statusText.textContent = { loading: "Carregando…", live: "Ao vivo", offline: "Offline" }[state.status]
}

function renderMarket(stagger) {
    const base = currencies[state.from]
    marketBase.textContent = base.code
    marketList.innerHTML = ""

    let i = 0
    for (const [key, c] of Object.entries(currencies)) {
        if (key === state.from) continue

        const li = document.createElement("li")
        li.innerHTML = `
            <button type="button" class="market-item${key === state.to ? " active" : ""}" data-key="${key}">
                ${flagTag(key)}
                <span class="market-name"><strong>${c.name}</strong><span>${c.code}</span></span>
                <span class="market-value">
                    <strong class="market-price"></strong>
                    <span class="change"></span>
                </span>
            </button>`

        const item = li.firstElementChild
        if (stagger) {
            item.classList.add("enter")
            item.style.animationDelay = `${i++ * 35}ms`
        }
        marketList.appendChild(li)
    }

    updateMarketValues()
}

// Atualiza só os preços e variações, sem recriar a lista
function updateMarketValues() {
    const base = currencies[state.from]
    for (const item of marketList.querySelectorAll(".market-item")) {
        const c = currencies[item.dataset.key]
        const price = c.rate / base.rate
        item.querySelector(".market-price").textContent =
            formatMoney(price, state.from, 2, rateDecimals(price, state.from))
        renderChange(item.querySelector(".change"), pairChange(c, base))
    }
}

function render({ animate = false, staggerMarket = false } = {}) {
    const from = currencies[state.from]
    const to = currencies[state.to]

    fromPicker.update(state.from)
    toPicker.update(state.to)
    fromName.textContent = from.name
    toName.textContent = to.name

    renderInput()
    renderChips()
    renderOutput(animate)
    renderRate()
    renderStatus()
    renderMarket(staggerMarket)
}

/* ---------- Ações ---------- */

function roundToInput(value, key) {
    const factor = 10 ** inputDecimals(key)
    return Math.round(value * factor) / factor
}

function setCurrency(role, key) {
    const other = role === "from" ? "to" : "from"
    if (state[role] === key) return

    const fromChanged = role === "from" || state[other] === key
    // Escolher a mesma moeda dos dois lados troca as duas de lugar
    if (state[other] === key) state[other] = state[role]
    state[role] = key

    if (fromChanged) state.amount = roundToInput(state.amount, state.from)
    render({ animate: true, staggerMarket: fromChanged })
}

swapButton.addEventListener("click", () => {
    ;[state.from, state.to] = [state.to, state.from]
    state.amount = roundToInput(state.amount, state.from)
    replayAnimation(swapButton, "spin")
    render({ animate: true, staggerMarket: true })
})

// Máscara: os dígitos digitados preenchem as casas decimais da direita para a esquerda
amountInput.addEventListener("input", () => {
    const d = inputDecimals(state.from)
    const digits = amountInput.value.replace(/\D/g, "").replace(/^0+/, "").slice(0, 15)
    state.amount = digits ? Number(digits) / 10 ** d : 0
    amountInput.value = digits ? formatNumber(state.amount, d, d) : ""
    fitFont(amountInput, [amountInput.value || amountInput.placeholder])
    updateActiveChip()
    renderOutput(false)
})

amountInput.addEventListener("focus", () => amountInput.select())

chipsEl.addEventListener("click", (e) => {
    const chip = e.target.closest(".chip")
    if (!chip) return
    state.amount = Number(chip.dataset.value)
    renderInput()
    updateActiveChip()
    renderOutput(true)
})

copyButton.addEventListener("click", async () => {
    const text = formatMoney(state.amount > 0 ? convert() : 0, state.to)
    const label = copyButton.querySelector("span")
    try {
        await navigator.clipboard.writeText(text)
        label.textContent = "Copiado!"
    } catch {
        label.textContent = "Não foi possível copiar"
    }
    copyButton.classList.add("copied")
    clearTimeout(copyButton._timer)
    copyButton._timer = setTimeout(() => {
        label.textContent = "Copiar valor"
        copyButton.classList.remove("copied")
    }, 1600)
})

// Clicar numa cotação a escolhe como moeda de destino
marketList.addEventListener("click", (e) => {
    const item = e.target.closest(".market-item")
    if (!item) return
    setCurrency("to", item.dataset.key)
    if (window.innerWidth < 900) converterCard.scrollIntoView({ behavior: "smooth", block: "start" })
})

window.addEventListener("resize", () => {
    fitFont(amountInput, [amountInput.value || amountInput.placeholder])
    fitFont(amountOutput, [amountOutput.textContent])
})

/* ---------- Cotações ao vivo ---------- */

async function fetchRates() {
    try {
        const response = await fetch(RATES_URL, { cache: "no-store" })
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const data = await response.json()

        for (const c of Object.values(currencies)) {
            const quote = data[`${c.code}BRL`]
            const bid = quote && parseFloat(quote.bid)
            if (bid > 0) {
                c.rate = bid
                c.change = parseFloat(quote.pctChange)
            }
        }

        state.status = "live"
        state.updatedAt = new Date()
    } catch (error) {
        console.warn("Não foi possível obter as cotações atuais:", error)
        if (state.status === "loading") state.status = "offline"
    }

    renderOutput(false)
    renderRate()
    renderStatus()
    updateMarketValues()
}

/* ---------- Início ---------- */

render({ staggerMarket: true })
fetchRates()
setInterval(fetchRates, REFRESH_MS)

// Recalcula o tamanho da fonte quando a fonte Poppins terminar de carregar
document.fonts?.ready.then(() => {
    fitFont(amountInput, [amountInput.value || amountInput.placeholder])
    fitFont(amountOutput, [amountOutput.textContent])
})
