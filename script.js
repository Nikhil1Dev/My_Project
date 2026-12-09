const API_BASE = window.location.protocol === "file:" ? "http://localhost:3000/api" : "/api";
const storefrontPreview = document.body.hasAttribute("data-storefront-preview");
let products = [];
let activeFilter = "all";
let query = "";
let sort = "featured";
let cart = JSON.parse(localStorage.getItem("kage-cart") || "[]");
let wishlist = new Set(JSON.parse(localStorage.getItem("kage-wishlist") || "[]"));
let recentlyViewed = JSON.parse(localStorage.getItem("kage-recent") || "[]");
const cloudStore = document.body.hasAttribute("data-cloud-store");
const signedPage = cloudStore && location.pathname === "/account/shop";
const accountApi = cloudStore ? "/account/api" : API_BASE;
let currentUser = null;
function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}
function enterAccount(view) { location.assign("/account/shop?view=" + view); }
let wishlistOpener = null;
const $ = (selector) => document.querySelector(selector);
const money = (value) => `₹${Number(value).toLocaleString("en-IN")}`;
const showToast = (message) => { const toast = $("#toast"); toast.textContent = message; toast.classList.add("show"); setTimeout(() => toast.classList.remove("show"), 2600); };
const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.content = theme === "dark" ? "#120f0d" : "#f3ece2";
  document.dispatchEvent(new CustomEvent("kage:theme", {detail:theme}));
  const button = $("#themeToggle");
  if (button) {
    const nextTheme = theme === "dark" ? "light" : "dark";
    button.textContent = theme === "dark" ? "☼" : "☾";
    button.setAttribute("aria-label", `Switch to ${nextTheme} theme`);
    button.setAttribute("aria-pressed", String(theme === "dark"));
    button.title = `Switch to ${nextTheme} theme`;
  }
}
function initTheme() {
  const savedTheme = localStorage.getItem("kage-theme");
  const lightScheme = window.matchMedia("(prefers-color-scheme: light)");
  applyTheme(savedTheme || (lightScheme.matches ? "light" : "dark"));
  lightScheme.addEventListener("change", (event) => {
    if (!localStorage.getItem("kage-theme")) applyTheme(event.matches ? "light" : "dark");
  });
  $("#themeToggle").addEventListener("click", () => {
    const theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    localStorage.setItem("kage-theme", theme);
    applyTheme(theme);
  });
}
function setMenu(open) {
  $("#categoryNav").classList.toggle("open", open);
  $("#menuToggle").setAttribute("aria-expanded", String(open));
  $("#menuToggle").setAttribute("aria-label", open ? "Close menu" : "Open menu");
  document.body.style.overflow = open ? "hidden" : "";
}
function initHeader() {
  const header = $("#siteHeader"); const intro = $("#intro");
  const update = () => header.classList.toggle("is-solid", window.scrollY > intro.offsetHeight - window.innerHeight * 1.05);
  update(); window.addEventListener("scroll", update, {passive:true}); window.addEventListener("resize", update);
  $("#categoryNav").addEventListener("click", (event) => { if (event.target.closest("a")) setMenu(false); });
  document.querySelectorAll("[data-contact]").forEach((link) => link.addEventListener("click", (event) => { event.preventDefault(); setMenu(false); openSupport(); }));
  document.querySelectorAll("[data-account]").forEach((link) => link.addEventListener("click", (event) => { event.preventDefault(); openAccount(); }));
}

async function loadProducts() {
  try {
    const response = await fetch(`${API_BASE}/products`);
    if (!response.ok) throw new Error("Catalog unavailable");
    products = await response.json();
    if (cloudStore) {
      cart = cart.flatMap(item => {
        const product = products.find(p => p.id === item.id);
        return product ? [{...product,quantity:item.quantity}] : [];
      });
      renderCart();
    }
    renderProducts();
    renderWishlist();
  } catch (error) {
    $("#productGrid").innerHTML = '<div class="catalog-error">Catalog is taking a breather. Start the server with <strong>node server.js</strong>, then refresh.</div>';
  }
}

function renderProducts() {
  let filtered = products.filter((product) => (activeFilter === "all" || product.category === activeFilter) && `${product.name} ${product.series} ${product.type}`.toLowerCase().includes(query.toLowerCase()));
  if (sort === "price-low") filtered = filtered.sort((a, b) => a.price - b.price);
  if (sort === "price-high") filtered = filtered.sort((a, b) => b.price - a.price);
  $("#emptyState").style.display = filtered.length ? "none" : "block";
  $("#productGrid").innerHTML = filtered.map((product) => `<article class="product-card">
    <div class="product-image"><img src="${escapeHtml(product.image)}" alt="${escapeHtml(product.character)} from ${escapeHtml(product.series)}" loading="lazy"><span class="badge">${escapeHtml(product.badge)}</span><button class="quick-view" data-view="${escapeHtml(product.id)}">QUICK VIEW</button><button class="wish ${wishlist.has(product.id) ? "saved" : ""}" data-wish="${escapeHtml(product.id)}" aria-label="${wishlist.has(product.id) ? "Remove from" : "Add to"} wishlist" aria-pressed="${wishlist.has(product.id)}">${wishlist.has(product.id) ? "♥" : "♡"}</button></div>
    <div class="product-info"><h3>${escapeHtml(product.name)}</h3><p>${escapeHtml(product.character)} · ${escapeHtml(product.type)}</p><span class="price">${money(product.price)} ${product.old > product.price ? `<del class="old-price">${money(product.old)}</del>` : ""}</span></div><button class="button button-red add-button" data-add="${escapeHtml(product.id)}" ${product.stock === 0 ? "disabled" : ""}>${product.stock === 0 ? "SOLD OUT" : "ADD TO BAG"} <span>+</span></button>
  </article>`).join("");
}

function saveCart() { localStorage.setItem("kage-cart", JSON.stringify(cart)); }
function updateCounts() {
  const count = cart.reduce((sum, item) => sum + item.quantity, 0);
  $("#cartCount").textContent = count; $("#drawerCount").textContent = `(${count})`; $("#wishlistCount").textContent = wishlist.size;
  $("#mobileCartCount").textContent = count; $("#mobileWishlistCount").textContent = wishlist.size;
  const subtotal = cart.reduce((sum, item) => sum + item.price * item.quantity, 0);
  $("#cartTotal").textContent = money(subtotal);
  const remaining = Math.max(0, 999 - subtotal);
  $("#shippingProgressText").textContent = remaining ? "Add more for free shipping" : "You unlocked free shipping";
  $("#shippingProgressValue").textContent = remaining ? `${money(remaining)} away` : "Unlocked";
  $("#shippingProgressBar").style.width = `${Math.min(100, (subtotal / 999) * 100)}%`;
  localStorage.setItem("kage-wishlist", JSON.stringify([...wishlist]));
}
function renderCart() {
  $("#cartItems").innerHTML = cart.length ? cart.map((item) => `<div class="cart-line"><img src="${escapeHtml(item.image)}" alt=""><div class="cart-line-details"><h4>${escapeHtml(item.name)}</h4><p>${money(item.price)} each</p><div class="quantity-control" aria-label="Quantity for ${escapeHtml(item.name)}"><button type="button" data-quantity="${escapeHtml(item.id)}" data-delta="-1" aria-label="Decrease quantity">−</button><span>${escapeHtml(item.quantity)}</span><button type="button" data-quantity="${escapeHtml(item.id)}" data-delta="1" aria-label="Increase quantity">+</button></div><button class="remove-line" data-remove="${escapeHtml(item.id)}">Remove</button></div></div>`).join("") : '<p class="cart-empty">Your bag is waiting for its first adventure.</p>';
  updateCounts(); saveCart();
}
function renderWishlist() {
  const savedProducts = products.filter((product) => wishlist.has(product.id));
  $("#wishlistItems").innerHTML = savedProducts.length ? savedProducts.map((product) => `<article class="wishlist-item"><img src="${escapeHtml(product.image)}" alt="${escapeHtml(product.character)} from ${escapeHtml(product.series)}" loading="lazy"><div class="wishlist-item-info"><h3>${escapeHtml(product.name)}</h3><span>${money(product.price)}</span><div><button class="wishlist-view" data-view="${escapeHtml(product.id)}">QUICK VIEW</button><button class="wishlist-remove" data-wish="${escapeHtml(product.id)}">REMOVE</button></div></div><button class="button button-red wishlist-add" data-add="${escapeHtml(product.id)}" ${product.stock === 0 ? "disabled" : ""}>${product.stock === 0 ? "SOLD OUT" : "ADD TO BAG"} <span>+</span></button></article>`).join("") : '<p class="wishlist-empty">Your wishlist is empty. Save pieces you love and they’ll be waiting here.</p>';
}
function openCart() { $("#cartDrawer").classList.add("open"); $("#backdrop").classList.add("open"); }
function closeCart() { $("#cartDrawer").classList.remove("open"); $("#backdrop").classList.remove("open"); }
function openWishlist() {
  wishlistOpener = document.activeElement;
  renderWishlist();
  $("#wishlistModal").classList.add("open");
  $("#wishlistModal").setAttribute("aria-hidden", "false");
  $("#wishlistButton").setAttribute("aria-expanded", "true");
  $("#mobileWishlist").setAttribute("aria-expanded", "true");
  $("#closeWishlist").focus();
}
function closeWishlist() {
  $("#wishlistModal").classList.remove("open");
  $("#wishlistModal").setAttribute("aria-hidden", "true");
  $("#wishlistButton").setAttribute("aria-expanded", "false");
  $("#mobileWishlist").setAttribute("aria-expanded", "false");
  if (wishlistOpener && wishlistOpener.isConnected) wishlistOpener.focus();
  else $("#wishlistButton").focus();
  wishlistOpener = null;
}
function openCheckout() { if (cloudStore && cart.length && !signedPage) return enterAccount("checkout"); if (storefrontPreview) return showToast("Checkout is unavailable in this storefront preview."); if (!cart.length) return showToast("Add a collectible before checking out."); $("#checkoutModal").classList.add("open"); $("#checkoutModal").setAttribute("aria-hidden", "false"); closeCart(); }
function openSupport() { if (storefrontPreview) return showToast("Contact is unavailable in this storefront preview."); $("#supportModal").classList.add("open"); $("#supportModal").setAttribute("aria-hidden", "false"); }
function renderAccount() {
  if (currentUser) {
    $("#accountContent").innerHTML = `<span class="eyebrow">YOUR KAGE ACCOUNT</span><h2>WELCOME,<br><em>${escapeHtml(currentUser.name.split(" ")[0].toUpperCase())}.</em></h2><p class="account-email">${escapeHtml(currentUser.email)}</p><div class="account-panel"><strong>MEMBER SINCE</strong><span>${new Date(currentUser.createdAt || Date.now()).toLocaleDateString("en-IN", {month:"long", year:"numeric"})}</span></div><div class="account-orders"><div class="account-orders-head"><strong>ORDER HISTORY</strong><span id="orderCount">Loading...</span></div><div id="orderHistory"><small>Loading your orders...</small></div></div><button class="button button-red" id="logoutButton">LOG OUT <span>↗</span></button>`;
    if (cloudStore) {
      $("#accountContent .account-panel").remove();
      if (currentUser.seller) {
        const link = document.createElement("a");
        link.href = "/account/seller"; link.className = "button button-red"; link.textContent = "Manage store";
        $("#logoutButton").before(link);
      }
    }
    loadOrderHistory();
  } else {
    $("#accountContent").innerHTML = `<div class="auth-tabs"><button class="active" data-auth-tab="login">LOG IN</button><button data-auth-tab="register">CREATE ACCOUNT</button></div><div id="authFormWrap">${authForm("login")}</div>`;
  }
  async function loadOrderHistory() {
    const target = $("#orderHistory"); const count = $("#orderCount");
    try {
      const response = await fetch(`${accountApi}/orders`, {credentials:"include"}); if (!response.ok) throw new Error("Unable to load orders.");
      const orders = await response.json(); count.textContent = `${orders.length} order${orders.length === 1 ? "" : "s"}`;
      target.innerHTML = orders.length ? orders.map((order) => `<div class="order-row"><span><strong>${escapeHtml(order.orderId)}</strong><small>${new Date(order.createdAt).toLocaleDateString("en-IN")}</small></span><b>${money(order.total)}</b><em>${escapeHtml(order.status)}</em></div>`).join("") : "<small>No orders yet. Your next drop belongs here.</small>";
    } catch (error) { count.textContent = ""; target.textContent = error.message; }
  }
}
function authForm(mode) {
  return `<span class="eyebrow">${mode === "login" ? "WELCOME BACK" : "JOIN THE INNER CIRCLE"}</span><h2>${mode === "login" ? "LOG IN TO<br><em>YOUR WORLD.</em>" : "MAKE IT<br><em>OFFICIAL.</em>"}</h2><form id="authForm"><input name="name" placeholder="Full name" ${mode === "login" ? "class=\"hidden-field\"" : "required"}><input name="email" type="email" placeholder="Email address" required><input name="password" type="password" placeholder="Password (8+ characters)" minlength="8" required><button class="button button-red" type="submit">${mode === "login" ? "LOG IN" : "CREATE ACCOUNT"} <span>↗</span></button><small id="authMessage"></small></form>`;
}
function openAccount() { if (cloudStore && (!signedPage || !currentUser)) return enterAccount("account"); if (storefrontPreview) return showToast("Accounts are unavailable in this storefront preview."); renderAccount(); $("#accountModal").classList.add("open"); }
function closeAccount() { $("#accountModal").classList.remove("open"); }
async function refreshUser() {
  if (cloudStore && !signedPage) return;
  try {
    const response = await fetch(cloudStore ? "/account/api/me" : API_BASE + "/auth/me", {credentials:"same-origin"});
    currentUser = response.ok ? await response.json() : null;
  } catch { currentUser = null; }
  $("#accountDot").classList.toggle("visible", Boolean(currentUser));
}

document.addEventListener("click", async (event) => {
  const add = event.target.closest("[data-add]"), wish = event.target.closest("[data-wish]"), remove = event.target.closest("[data-remove]"), quantity = event.target.closest("[data-quantity]"), filter = event.target.closest("[data-filter]"), view = event.target.closest("[data-view]");
  if (add) { const product = products.find((item) => item.id === Number(add.dataset.add)); if (!product) return; if (product.stock === 0) return showToast("This item is sold out."); const existing = cart.find((item) => item.id === product.id); if (existing && existing.quantity >= product.stock) return showToast("No more stock available."); existing ? existing.quantity++ : cart.push({...product, quantity:1}); if ($("#wishlistModal").classList.contains("open")) closeWishlist(); renderCart(); openCart(); showToast(`${product.name} added to your bag`); }
  if (wish) { const id = Number(wish.dataset.wish); wishlist.has(id) ? wishlist.delete(id) : wishlist.add(id); renderProducts(); updateCounts(); renderWishlist(); showToast(wishlist.has(id) ? "Saved to your wishlist" : "Removed from wishlist"); }
  if (remove) { cart = cart.filter((item) => item.id !== Number(remove.dataset.remove)); renderCart(); }
  if (quantity) {
    const item = cart.find((entry) => entry.id === Number(quantity.dataset.quantity));
    if (item) {
      const nextQuantity = item.quantity + Number(quantity.dataset.delta);
      const available = products.find(product => product.id === item.id)?.stock;
      if (Number(quantity.dataset.delta) > 0 && nextQuantity > available) return showToast("No more stock available.");
      cart = nextQuantity > 0 ? cart.map((entry) => entry.id === item.id ? {...entry, quantity:nextQuantity} : entry) : cart.filter((entry) => entry.id !== item.id);
      renderCart();
    }
  }
  if (filter) { activeFilter = filter.dataset.filter; document.querySelectorAll(".franchise").forEach((item) => item.classList.toggle("active", item === filter)); renderProducts(); $("#shop").scrollIntoView({behavior:"smooth", block:"start"}); }
  if (view) {
    const product = products.find((item) => item.id === Number(view.dataset.view));
    if (!product) return;
    if ($("#wishlistModal").classList.contains("open")) closeWishlist();
    recentlyViewed = [product.id, ...recentlyViewed.filter((id) => id !== product.id)].slice(0, 4); localStorage.setItem("kage-recent", JSON.stringify(recentlyViewed));
    $("#productModalContent").innerHTML = `<div class="product-modal-layout"><img src="${escapeHtml(product.image)}" alt="${escapeHtml(product.character)} from ${escapeHtml(product.series)}"><div><span class="eyebrow">${escapeHtml(product.series)} / ${escapeHtml(product.type)}</span><h2>${escapeHtml(product.name)}</h2><p class="modal-description">Official character reference: ${escapeHtml(product.character)}. A collector-ready piece designed to bring your favourite universe into your space. Carefully packed and shipped across India.</p><strong class="modal-price">${money(product.price)}</strong><button class="button button-red modal-add" data-add="${escapeHtml(product.id)}" ${product.stock === 0 ? "disabled" : ""}>${product.stock === 0 ? "SOLD OUT" : "ADD TO BAG"} <span>+</span></button><small>COD available · Free shipping over ₹999</small><div class="review-summary" id="reviewSummary">Loading collector reviews...</div></div></div>`;
    $("#productModal").classList.add("open"); $("#productModal").setAttribute("aria-hidden", "false");
    fetch(`${API_BASE}/products/${escapeHtml(product.id)}/reviews`).then((response) => response.json()).then((reviews) => { const target = $("#reviewSummary"); if (target) target.innerHTML = reviews.length ? `<strong>★★★★★ ${reviews.reduce((sum, review) => sum + review.rating, 0) / reviews.length}/5</strong><span>${escapeHtml(reviews[0].text)}</span>` : "<span>Be the first collector to review this drop.</span>"; }).catch(() => {});
  }
  const authTab = event.target.closest("[data-auth-tab]");
  if (authTab) { document.querySelectorAll("[data-auth-tab]").forEach((item) => item.classList.toggle("active", item === authTab)); $("#authFormWrap").innerHTML = authForm(authTab.dataset.authTab); }
  if (event.target.closest("#logoutButton")) { if (cloudStore) { try { const reply = await fetch("/account/api/logout",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"}); if (!reply.ok && reply.status !== 401) throw new Error(); location.assign("/"); } catch { showToast("Could not sign out. Try again."); } return; } fetch(`${API_BASE}/auth/logout`, {method:"POST", credentials:"include"}); currentUser = null; localStorage.removeItem("kage-user"); renderAccount(); refreshUser(); showToast("You are logged out"); }
});
$("#searchInput").addEventListener("input", (event) => { query = event.target.value.trim(); renderProducts(); });
$("#mobileSearchInput").addEventListener("input", (event) => { query = event.target.value.trim(); $("#searchInput").value = query; renderProducts(); });
$("#sortSelect").addEventListener("change", (event) => { sort = event.target.value; renderProducts(); });
$("#openCart").addEventListener("click", openCart); $("#closeCart").addEventListener("click", closeCart); $("#backdrop").addEventListener("click", closeCart);
$("#wishlistButton").addEventListener("click", openWishlist); $("#mobileWishlist").addEventListener("click", openWishlist); $("#closeWishlist").addEventListener("click", closeWishlist);
$("#menuToggle").addEventListener("click", () => setMenu(!$("#categoryNav").classList.contains("open")));
$("#scrollLeft").addEventListener("click", () => $("#franchiseRow").scrollBy({left:-300, behavior:"smooth"})); $("#scrollRight").addEventListener("click", () => $("#franchiseRow").scrollBy({left:300, behavior:"smooth"}));
$("#closeCheckout").addEventListener("click", () => $("#checkoutModal").classList.remove("open")); $(".checkout-button").addEventListener("click", openCheckout);
$("#accountButton").addEventListener("click", openAccount); $("#closeAccount").addEventListener("click", closeAccount);
$("#closeProduct").addEventListener("click", () => $("#productModal").classList.remove("open"));
$("#closeSupport").addEventListener("click", () => $("#supportModal").classList.remove("open"));
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    if ($("#wishlistModal").classList.contains("open")) closeWishlist();
    if ($("#cartDrawer").classList.contains("open")) closeCart();
    if ($("#categoryNav").classList.contains("open")) setMenu(false);
    document.querySelectorAll(".modal.open").forEach((modal) => { if (modal.id !== "wishlistModal") { modal.classList.remove("open"); modal.setAttribute("aria-hidden", "true"); } });
  }
});
$("#mobileCart").addEventListener("click", openCart);
$("#mobileAccount").addEventListener("click", openAccount);
$("#mobileMenu").addEventListener("click", () => setMenu(!$("#categoryNav").classList.contains("open")));
document.addEventListener("submit", async (event) => {
  if (event.target.id === "authForm") {
    event.preventDefault(); const data = Object.fromEntries(new FormData(event.target)); const mode = data.name ? "register" : "login"; const message = $("#authMessage"); const button = event.target.querySelector("button"); button.disabled = true;
    try { const response = await fetch(`${API_BASE}/auth/${mode}`, {method:"POST", headers:{"Content-Type":"application/json"}, credentials:"include", body:JSON.stringify(data)}); const result = await response.json(); if (!response.ok) throw new Error(result.error); currentUser = result.user; closeAccount(); refreshUser(); showToast(`Welcome${currentUser.name ? `, ${currentUser.name.split(" ")[0]}` : ""}!`); } catch (error) { message.textContent = error.message; } finally { button.disabled = false; }
  }
  if (event.target.id === "checkoutForm") {
    event.preventDefault(); const form = new FormData(event.target); const button = event.target.querySelector("button"); button.disabled = true;
    try {
      const {coupon, deliveryMethod, paymentMethod, ...customer} = Object.fromEntries(form);
      const items = cart.map(({id,quantity}) => ({id,quantity}));
      const payload = JSON.stringify({customer,coupon,deliveryMethod,paymentMethod,items});
      const digest = cloudStore && await crypto.subtle.digest("SHA-256", new TextEncoder().encode(payload + currentUser?.id));
      const hash = digest ? Array.from(new Uint8Array(digest)).join("-") : "";
      const attempt = JSON.parse(sessionStorage.getItem("kage-attempt") || "null");
      const key = attempt?.hash === hash ? attempt.key : (cloudStore ? crypto.randomUUID() : "local");
      sessionStorage.setItem("kage-attempt",JSON.stringify({hash,key}));
      const response = await fetch(accountApi + "/orders", {method:"POST", headers:{"Content-Type":"application/json","Idempotency-Key":key},body:payload});
      if (cloudStore && (response.redirected || response.status === 401)) return enterAccount("checkout");
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      sessionStorage.removeItem("kage-attempt"); cart = []; renderCart();
      $("#checkoutModal").classList.remove("open"); event.target.reset(); loadProducts();
      showToast("Order confirmed · " + money(result.total));
    } catch (error) { showToast(error.message); } finally { button.disabled = false; }
  }
  if (event.target.id === "supportForm") {
    event.preventDefault(); const message = $("#supportMessage"); const button = event.target.querySelector("button"); button.disabled = true;
    try { const response = await fetch(`${API_BASE}/support`, {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(Object.fromEntries(new FormData(event.target)))}); const result = await response.json(); if (!response.ok) throw new Error(result.error); message.textContent = result.message; event.target.reset(); } catch (error) { message.textContent = error.message; } finally { button.disabled = false; }
  }
});
$("#newsletterForm").addEventListener("submit", async (event) => { event.preventDefault(); const email = $("#emailInput").value; const message = $("#newsletterMessage"); try { const response = await fetch(`${API_BASE}/newsletter`, {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({email})}); const result = await response.json(); if (!response.ok) throw new Error(result.error); message.textContent = result.message; event.target.reset(); } catch (error) { message.textContent = error.message; } });
if (storefrontPreview) {
  const notice = document.createElement("p");
  notice.textContent = "Newsletter sign-ups are unavailable in this storefront preview.";
  $("#newsletterForm").replaceWith(notice);
}
initTheme(); initHeader(); renderCart(); loadProducts();
if (!storefrontPreview) refreshUser().then(() => {
  if (!signedPage) return;
  if (!currentUser) return showToast("Sign-in expired. Reload this page to continue.");
  const view = new URLSearchParams(location.search).get("view");
  if (view === "checkout") openCheckout();
  if (view === "account") openAccount();
});
