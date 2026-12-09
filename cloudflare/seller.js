const el = id => document.getElementById(id);
const form = el("productForm");
let editing = null;
let offset = 0;
let ordersRequest = 0;
const money = value => "₹" + value.toLocaleString("en-IN");
function node(tag,text) { const element = document.createElement(tag); element.textContent = text; return element; }
function report(message) { el("notice").textContent = message; }
async function api(path,data) {
  const response = await fetch(path,data ? {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)} : {});
  if (response.redirected || !response.headers.get("Content-Type")?.includes("application/json")) throw new Error("Sign-in expired. Reload this page.");
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Request failed.");
  return result;
}
function action(title,fn) {
  const button = node("button",title);
  button.onclick = async () => {
    button.disabled = true;
    try { await fn(); } catch (error) { report(error.message); } finally { button.disabled = false; }
  };
  return button;
}
async function orders() {
  const seq = ++ordersRequest;
  const result = await api("/account/api/seller/orders?offset="+offset);
  if (seq !== ordersRequest) return;
  const list = el("orderList"); list.replaceChildren();
  if (!result.orders.length) list.append(node("p","No orders on this page."));
  for (const order of result.orders) {
    const row = node("article",""); row.className = "order";
    const customer = order.customer;
    row.append(node("h3",customer.customerName + " · " + money(order.total)),node("p",order.status.toUpperCase() + " · " + new Date(order.createdAt).toLocaleString() + " · " + order.orderId));
    row.append(node("p",[customer.address,customer.city,customer.postalCode].join(", ")),node("p",[customer.phone,customer.email,order.deliveryMethod + " delivery","Cash on delivery"].join(" · ")));
    const items = node("ul",""); order.items.forEach(item => items.append(node("li",item.quantity + " × " + item.name))); row.append(items);
    const next = {pending:"shipped",shipped:"delivered"}[order.status];
    if (next) row.append(action("Mark as " + next, async () => {
      await api("/account/api/seller/orders",{orderId:order.orderId,status:next}); await orders(); report("Order marked as " + next + ".");
    }));
    list.append(row);
  }
  el("previous").hidden = offset === 0; el("next").hidden = !result.more;
}
function edit(product) {
  editing = product; form.reset(); form.hidden = false;
  el("formTitle").textContent = product ? "Edit product" : "Add product";
  if (product) for (const input of form.elements) if (input.name) input.value = product[input.name] ?? "";
  form.elements.name.focus();
}
async function products() {
  const result = await api("/api/products");
  const list = el("productList"); list.replaceChildren();
  for (const product of result) {
    const row = node("div",""); row.className = "product";
    row.append(node("span",product.name + " · " + money(product.price) + " · " + product.stock + " in stock"),action("Edit",() => edit(product))); list.append(row);
  }
}
async function select(tab) {
  const showOrders = tab === "orders";
  el("orders").hidden = !showOrders; el("products").hidden = showOrders;
  el("ordersTab").setAttribute("aria-pressed",String(showOrders)); el("productsTab").setAttribute("aria-pressed",String(!showOrders));
  report("Loading…");
  try { await (showOrders ? orders() : products()); report(""); } catch (error) { report(error.message); }
}
el("ordersTab").onclick = () => select("orders"); el("productsTab").onclick = () => select("products");
el("refresh").onclick = () => select("orders");
el("previous").onclick = () => { offset = Math.max(0,offset-30); select("orders"); };
el("next").onclick = () => { offset += 30; select("orders"); };
el("add").onclick = () => edit(null); el("cancel").onclick = () => { form.hidden = true; };
form.onsubmit = async event => {
  event.preventDefault(); const button = form.querySelector("[type=submit]"); button.disabled = true;
  const data = Object.fromEntries(new FormData(form)); data.price = Number(data.price); data.stock = Number(data.stock);
  if (editing) data.revision = editing.revision;
  try {
    await api("/account/api/seller/products" + (editing ? "/" + editing.id : ""),data);
    form.hidden = true; await products(); report("Product saved.");
  } catch (error) { report(error.message); } finally { button.disabled = false; }
};
select("orders");
