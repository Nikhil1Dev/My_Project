const API_BASE = window.location.protocol === "file:" ? "http://localhost:3000/api" : "/api";
let products = [];
let activeFilter = "all";
let query = "";
let sort = "featured";
let cart = JSON.parse(localStorage.getItem("kage-cart") || "[]");
let wishlist = new Set(JSON.parse(localStorage.getItem("kage-wishlist") || "[]"));
let recentlyViewed = JSON.parse(localStorage.getItem("kage-recent") || "[]");
let currentUser = null;
localStorage.removeItem("kage-user");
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

async function readApiJson(response) {
  const unavailable = new Error("Store API unavailable (HTTP " + response.status + "). Please try again later.");
  if (!response.headers.get("content-type")?.includes("application/json")) throw unavailable;
  let data;
  try { data = await response.json(); } catch { throw unavailable; }
  if (!data || typeof data !== "object") throw unavailable;
  if (!response.ok) throw typeof data.error === "string" ? new Error(data.error) : unavailable;
  return data;
}

async function loadProducts() {
  try {
    const response = await fetch(`${API_BASE}/products`);
    products = await readApiJson(response);
    // Restore only current catalogue items, with the current photo and price.
    const byId = new Map(products.map(product => [product.id, product]));
    cart = cart.filter(item => byId.has(item.id))
      .map(({id, quantity}) => ({...byId.get(id), quantity}));
    wishlist = new Set([...wishlist].filter(id => byId.has(id)));
    recentlyViewed = recentlyViewed.filter(id => byId.has(id));
    localStorage.setItem("kage-recent", JSON.stringify(recentlyViewed));
    renderCart();
    renderProducts();
    renderWishlist();
  } catch (error) {
    $("#productGrid").innerHTML = '<div class="catalog-error">The catalogue is unavailable. Please refresh the page in a moment.</div>';
  }
}

function productPrice(product) {
  return `<div class="sale-price"><strong>${money(product.price)}</strong>
    <span>MRP <del>${money(product.old)}</del></span>
    <b>${product.badge}</b></div>`;
}

function productGallery(product) {
  const [cover] = product.gallery;
  return `<div class="product-gallery" role="group" aria-label="Product photos">
    <img class="gallery-cover" src="${cover.src}" alt="${cover.alt}" loading="lazy">
    <div class="gallery-thumbs">
      ${product.gallery.map((photo, i) => `<button type="button" data-photo aria-pressed="${i === 0}">
        <img src="${photo.src}" alt="${photo.alt}" loading="lazy">
      </button>`).join("")}
    </div>
  </div>`;
}

function closeProduct() {
  $("#productModal").classList.remove("open");
  $("#productModal").setAttribute("aria-hidden", "true");
}

function renderProducts() {
  let filtered = products.filter((product) => (activeFilter === "all" || product.category === activeFilter) && `${product.name} ${product.series} ${product.type}`.toLowerCase().includes(query.toLowerCase()));
  if (sort === "price-low") filtered = filtered.sort((a, b) => a.price - b.price);
  if (sort === "price-high") filtered = filtered.sort((a, b) => b.price - a.price);
  $("#emptyState").style.display = filtered.length ? "none" : "block";
  $("#productGrid").innerHTML = filtered.map((product) => `<article class="product-card">
    ${productGallery(product)}
    <div class="product-info">
      <span class="eyebrow">${product.series}</span>
      <h3>${product.name}</h3>
      ${productPrice(product)}
      <p>${product.description.split("\n\n")[0]}</p>
      <button class="view-details" data-view="${product.id}" aria-haspopup="dialog">View full details <span aria-hidden="true">↗</span></button>
      <div class="product-actions">
        <button class="button button-red add-button" data-add="${product.id}">Add to bag <span>+</span></button>
        <button class="wish" data-wish="${product.id}" aria-label="Save to wishlist" aria-pressed="${wishlist.has(product.id)}">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20s-9-5.3-9-11a5 5 0 0 1 9-3 5 5 0 0 1 9 3c0 5.7-9 11-9 11Z"/></svg>
        </button>
      </div>
    </div>
  </article>`).join("");
}

function saveCart() { localStorage.setItem("kage-cart", JSON.stringify(cart.map(({id, quantity}) => ({id, quantity})))); }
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
  $("#cartItems").innerHTML = cart.length ? cart.map((item) => `<div class="cart-line"><img src="${item.image}" alt=""><div class="cart-line-details"><h4>${item.name}</h4><p>${money(item.price)} each</p><div class="quantity-control" aria-label="Quantity for ${item.name}"><button type="button" data-quantity="${item.id}" data-delta="-1" aria-label="Decrease quantity">−</button><span>${item.quantity}</span><button type="button" data-quantity="${item.id}" data-delta="1" aria-label="Increase quantity">+</button></div><button class="remove-line" data-remove="${item.id}">Remove</button></div></div>`).join("") : '<p class="cart-empty">Your bag is waiting for its first adventure.</p>';
  updateCounts(); saveCart();
}
function renderWishlist() {
  const savedProducts = products.filter((product) => wishlist.has(product.id));
  $("#wishlistItems").innerHTML = savedProducts.length ? savedProducts.map((product) => `<article class="wishlist-item"><img src="${product.image}" alt="${product.character} from ${product.series}" loading="lazy"><div class="wishlist-item-info"><h3>${product.name}</h3><span>${money(product.price)}</span><div><button class="wishlist-view" data-view="${product.id}">QUICK VIEW</button><button class="wishlist-remove" data-wish="${product.id}">REMOVE</button></div></div><button class="button button-red wishlist-add" data-add="${product.id}">ADD TO BAG <span>+</span></button></article>`).join("") : '<p class="wishlist-empty">Your wishlist is empty. Save pieces you love and they’ll be waiting here.</p>';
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
async function openCheckout() { await refreshUser(); if (!currentUser) {closeCart();openAccount();return showToast("Sign in before checkout.");} if (currentUser.role==="seller") return showToast("Please shop with a customer account."); if (!cart.length) return showToast("Add a collectible before checking out."); $("#checkoutModal").classList.add("open"); $("#checkoutModal").setAttribute("aria-hidden", "false"); closeCart(); }
function openSupport() { $("#supportModal").classList.add("open"); $("#supportModal").setAttribute("aria-hidden", "false"); }
function renderAccount() {
  if (currentUser?.role==="seller") {
    $("#accountContent").innerHTML='<h2>Seller account</h2><a class="button button-red" href="/seller/dashboard">Open dashboard</a><button class="button" id="logoutButton">Sign out</button>';
    return;
  }
  if (currentUser) {
    $("#accountContent").innerHTML = `<span class="eyebrow">YOUR ASTRA ACCOUNT</span><h2>WELCOME,<br><em id="profileName">.</em></h2><p class="account-email"></p><div class="account-panel"><strong>MEMBER SINCE</strong><span>${new Date(currentUser.createdAt || Date.now()).toLocaleDateString("en-IN", {month:"long", year:"numeric"})}</span></div><div class="account-orders"><div class="account-orders-head"><strong>ORDER HISTORY</strong><span id="orderCount">Loading...</span></div><div id="orderHistory"><small>Loading your orders...</small></div></div><button class="button button-red" id="logoutButton">LOG OUT <span>↗</span></button>`;
    $("#profileName").textContent=currentUser.name.split(" ")[0].toUpperCase();
    $(".account-email").textContent=currentUser.email||currentUser.phone;
    loadOrderHistory();
  } else {
    $("#accountContent").innerHTML = `<div class="auth-tabs"><button class="active" data-auth-tab="login">LOG IN</button><button data-auth-tab="register">CREATE ACCOUNT</button></div><div id="authFormWrap">${authForm("login")}</div>`;
  }
  async function loadOrderHistory() {
    const target = $("#orderHistory"); const count = $("#orderCount");
    try {
      const response = await fetch(`${API_BASE}/orders`, {credentials:"include"});
      const orders = await readApiJson(response); count.textContent = `${orders.length} order${orders.length === 1 ? "" : "s"}`;
      target.innerHTML = orders.length ? orders.slice(0, 4).map((order) => `<div class="order-row"><span><strong>${order.orderId}</strong><small>${new Date(order.createdAt).toLocaleDateString("en-IN")}</small></span><b>${money(order.total)}</b><em>${order.status}</em></div>`).join("") : "<small>No orders yet. Your next drop belongs here.</small>";
    } catch (error) { count.textContent = ""; target.textContent = error.message; }
  }
}
let options = {};
let flowIdentity = "";
function authForm(mode) {
  const headings = {login:"Log in to<br><em>your world.</em>",register:"Make it<br><em>official.</em>",
    phone:"Phone sign in",recover:"Reset password",reset:"New password",verify:"Verify email","verify-phone":"Verify phone"};
  const code = ["verify","verify-phone","reset"].includes(mode);
  const fields=[];
  if (mode==="register") fields.push('<input name="name" autocomplete="name" placeholder="Full name" maxlength="80" required>');
  if (!code) fields.push(mode==="phone"
    ? '<input name="phone" type="tel" autocomplete="tel" placeholder="Phone with country code (+91…)" required>'
    : '<input name="email" type="email" autocomplete="email" placeholder="Email address" required>');
  if (code) fields.push('<p>Enter the code sent to you if your request was accepted.</p><input name="token" inputmode="numeric" autocomplete="one-time-code" placeholder="Verification code" required>');
  if (["login","register","reset"].includes(mode)) {
    const login=mode==="login";
    fields.push('<input name="password" type="password" autocomplete="'+(login?'current-password':'new-password')+'" placeholder="'+(login?'Password':'Password (15–128 characters)')+'" minlength="'+(login?1:15)+'" maxlength="128" required>');
  }
  const labels={login:"Log in",register:"Create account",recover:"Send code",phone:"Send code",reset:"Update password"};
  const extras=[];
  if (mode==="login" && options.managed) extras.push('<button type="button" data-flow="recover">Forgot password?</button>');
  if (["login","register"].includes(mode)) {
    if (options.google) extras.push('<button type="button" data-flow="google">Continue with Google</button>');
    if (options.sms) extras.push('<button type="button" data-flow="phone">Continue with phone</button>');
  }
  return '<span class="eyebrow">ASTRA ACCOUNT</span><h2>'+headings[mode]+'</h2><form method="post" id="authForm" data-mode="'+mode+'">'+fields.join("")+
    '<button class="button button-red" type="submit">'+(labels[mode]||"Verify")+'</button>'+extras.join("")+'<small role="status" id="authMessage"></small></form>';
}
async function signIn(form,mode) {
  const data=mode==="google"?{}:Object.fromEntries(new FormData(form));
  if (mode==="verify-phone") data.phone=flowIdentity;
  if (["reset","verify"].includes(mode)) data.email=flowIdentity;
  const message=form.querySelector("#authMessage");
  const buttons=form.querySelectorAll("button");
  buttons.forEach(b=>b.disabled=true);
  try {
    const response=await fetch(API_BASE+"/auth/"+mode,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
    const result=await readApiJson(response);
    if (result.url) return location.assign(result.url);
    if (result.next) {
      flowIdentity=data.phone||data.email;
      $("#authFormWrap").innerHTML=authForm(result.next);
      if (mode==="reset") $("#authMessage").textContent="Password updated. Sign in again.";
      return;
    }
    await refreshUser();
    if (!currentUser) throw new Error("Could not confirm your session. Please allow cookies and try again.");
    closeAccount();
    showToast("Welcome, "+result.user.name.split(" ")[0]+"!");
  } catch(error) {message.textContent=error.message;}
  finally {buttons.forEach(b=>b.disabled=false);}
}
async function openAccount() {
  $("#accountContent").textContent="Loading account…";
  $("#accountModal").classList.add("open");
  try {
    const [, settings] = await Promise.all([refreshUser(), fetch(API_BASE+"/auth/options").then(readApiJson)]);
    options = settings;
    renderAccount();
  } catch (error) {
    $("#accountContent").textContent = error.message;
  }
}
function closeAccount() { $("#accountModal").classList.remove("open"); }
async function refreshUser() {
  currentUser=null;
  try {
    const response=await fetch(API_BASE+"/auth/me");
    if (response.ok) currentUser=await readApiJson(response);
  } catch {}
  $("#accountDot").classList.toggle("visible",Boolean(currentUser));
}
async function logout() {
  try {
    const response=await fetch(API_BASE+"/auth/logout",{method:"POST"});
    if (!response.ok) throw new Error();
    currentUser=null;
    $("#accountDot").classList.remove("visible");
    renderAccount();
    showToast("You are logged out");
  } catch {showToast("Could not sign out. Please retry.");}
}

document.addEventListener("click", (event) => {
  const thumb = event.target.closest("[data-photo]");
  if (thumb) {
    const gallery = thumb.closest(".product-gallery");
    const photo = thumb.querySelector("img");
    const cover = gallery.querySelector(".gallery-cover");
    cover.src = photo.src;
    cover.alt = photo.alt;
    gallery.querySelectorAll("[data-photo]").forEach(button => button.setAttribute("aria-pressed", button === thumb));
  }
  const add = event.target.closest("[data-add]"), wish = event.target.closest("[data-wish]"), remove = event.target.closest("[data-remove]"), quantity = event.target.closest("[data-quantity]"), filter = event.target.closest("[data-filter]"), view = event.target.closest("[data-view]");
  if (add) { const product = products.find((item) => item.id === Number(add.dataset.add)); if (!product) return; const existing = cart.find((item) => item.id === product.id); existing ? existing.quantity++ : cart.push({...product, quantity:1}); if ($("#wishlistModal").classList.contains("open")) closeWishlist(); closeProduct(); renderCart(); openCart(); showToast(`${product.name} added to your bag`); }
  if (wish) { const id = Number(wish.dataset.wish); wishlist.has(id) ? wishlist.delete(id) : wishlist.add(id); document.querySelector('.wish[data-wish="' + id + '"]')?.setAttribute("aria-pressed", wishlist.has(id)); updateCounts(); renderWishlist(); showToast(wishlist.has(id) ? "Saved to your wishlist" : "Removed from wishlist"); }
  if (remove) { cart = cart.filter((item) => item.id !== Number(remove.dataset.remove)); renderCart(); }
  if (quantity) {
    const item = cart.find((entry) => entry.id === Number(quantity.dataset.quantity));
    if (item) {
      const nextQuantity = item.quantity + Number(quantity.dataset.delta);
      cart = nextQuantity > 0 ? cart.map((entry) => entry.id === item.id ? {...entry, quantity:nextQuantity} : entry) : cart.filter((entry) => entry.id !== item.id);
      renderCart();
    }
  }
  if (filter) { activeFilter = filter.dataset.filter; document.querySelectorAll(".franchise").forEach((item) => item.classList.toggle("active", item.dataset.filter === activeFilter)); renderProducts(); $("#shop").scrollIntoView({behavior:"smooth", block:"start"}); }
  if (view) {
    const product = products.find((item) => item.id === Number(view.dataset.view));
    if (!product) return;
    if ($("#wishlistModal").classList.contains("open")) closeWishlist();
    recentlyViewed = [product.id, ...recentlyViewed.filter((id) => id !== product.id)].slice(0, 4); localStorage.setItem("kage-recent", JSON.stringify(recentlyViewed));
    $("#productModalContent").innerHTML = `<div class="product-modal-layout">
      <div class="modal-purchase">
        ${productGallery(product)}
        ${productPrice(product)}
        <button class="button button-red modal-add" data-add="${product.id}">Add to bag <span>+</span></button>
        <small>COD available · Free shipping over ₹999</small>
      </div>
      <div>
        <span class="eyebrow">${product.series}</span>
        <h2 id="productTitle">${product.name}</h2>
        <div class="modal-description">
          ${product.description.split("\n\n").map(text => `<p>${text}</p>`).join("")}
          <h3>Key Features</h3>
          <ul>${product.features.map(feature => `<li>${feature}</li>`).join("")}</ul>
          <h3>Package Includes</h3><p>${product.packageIncludes}</p>
          <h3>Care Instructions</h3><p>${product.care}</p>
          <p><strong>Note</strong> ${product.note}</p>
        </div>
        <div class="review-summary" id="reviewSummary">Loading collector reviews...</div>
      </div>
    </div>`;
    $(".product-modal-card").scrollTop = 0;
    $("#productModal").classList.add("open"); $("#productModal").setAttribute("aria-hidden", "false");
    $("#closeProduct").focus({preventScroll:true});
    fetch(`${API_BASE}/products/${product.id}/reviews`).then(readApiJson).then((reviews) => { const target = $("#reviewSummary"); if (target) target.innerHTML = reviews.length ? `<strong>★★★★★ ${reviews.reduce((sum, review) => sum + review.rating, 0) / reviews.length}/5</strong><span>${reviews[0].text}</span>` : "<span>Be the first collector to review this drop.</span>"; }).catch(() => {});
  }
  const authTab = event.target.closest("[data-auth-tab]");
  if (authTab) { document.querySelectorAll("[data-auth-tab]").forEach((item) => item.classList.toggle("active", item === authTab)); $("#authFormWrap").innerHTML = authForm(authTab.dataset.authTab); }
  const flow=event.target.closest("[data-flow]")?.dataset.flow;
  if (flow==="google") signIn($("#authForm"),flow);
  else if (flow) $("#authFormWrap").innerHTML=authForm(flow);
  if (event.target.closest("#logoutButton")) logout();
});
$("#searchInput").addEventListener("input", (event) => { query = event.target.value.trim(); renderProducts(); });
$("#mobileSearchInput").addEventListener("input", (event) => { query = event.target.value.trim(); $("#searchInput").value = query; renderProducts(); });
$("#sortSelect").addEventListener("change", (event) => { sort = event.target.value; renderProducts(); });
$("#openCart").addEventListener("click", openCart); $("#closeCart").addEventListener("click", closeCart); $("#backdrop").addEventListener("click", closeCart);
$("#wishlistButton").addEventListener("click", openWishlist); $("#mobileWishlist").addEventListener("click", openWishlist); $("#closeWishlist").addEventListener("click", closeWishlist);
$("#menuToggle").addEventListener("click", () => setMenu(!$("#categoryNav").classList.contains("open")));
$("#closeCheckout").addEventListener("click", () => $("#checkoutModal").classList.remove("open")); $(".checkout-button").addEventListener("click", openCheckout);
$("#accountButton").addEventListener("click", openAccount); $("#closeAccount").addEventListener("click", closeAccount);
$("#closeProduct").addEventListener("click", closeProduct);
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
    event.preventDefault();
    await signIn(event.target,event.target.dataset.mode);
  }
  if (event.target.id === "checkoutForm") {
    event.preventDefault(); const form = new FormData(event.target); const button = event.target.querySelector("button"); button.disabled = true;
    try { const response = await fetch(`${API_BASE}/orders`, {method:"POST", headers:{"Content-Type":"application/json"}, credentials:"include", body:JSON.stringify({customer:Object.fromEntries(form), deliveryMethod:form.get("deliveryMethod"), paymentMethod:form.get("paymentMethod"), coupon:form.get("coupon"), items:cart.map(({id,quantity})=>({id,quantity}))})}); const result = await readApiJson(response); cart = []; renderCart(); $("#checkoutModal").classList.remove("open"); event.target.reset(); showToast(`${result.orderId} confirmed${result.discount ? ` · ${money(result.discount)} saved` : ""}`); } catch (error) { showToast(error.message); } finally { button.disabled = false; }
  }
  if (event.target.id === "supportForm") {
    event.preventDefault(); const message = $("#supportMessage"); const button = event.target.querySelector("button"); button.disabled = true;
    try { const response = await fetch(`${API_BASE}/support`, {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(Object.fromEntries(new FormData(event.target)))}); const result = await readApiJson(response); message.textContent = result.message; event.target.reset(); } catch (error) { message.textContent = error.message; } finally { button.disabled = false; }
  }
});
$("#newsletterForm").addEventListener("submit", async (event) => { event.preventDefault(); const email = $("#emailInput").value; const message = $("#newsletterMessage"); try { const response = await fetch(`${API_BASE}/newsletter`, {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({email})}); const result = await readApiJson(response); message.textContent = result.message; event.target.reset(); } catch (error) { message.textContent = error.message; } });
initTheme(); initHeader(); loadProducts(); refreshUser();

const googleResult=new URLSearchParams(location.search).get("login");
if (googleResult) {
  history.replaceState(null,"",location.pathname);
  openAccount();
  if (googleResult==="failed") showToast("Google sign-in failed. Please retry.");
}
