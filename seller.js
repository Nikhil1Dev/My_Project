const form=document.querySelector('#sellerLogin');
const statusLine=document.querySelector('[role=status]');
const signIn='/seller/login';
if (form) {
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const button=form.querySelector('button');
    button.disabled=true;
    statusLine.textContent='Checking credentials…';
    try {
      const response=await fetch('/api/seller/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(Object.fromEntries(new FormData(form)))});
      const result=await response.json();
      if (!response.ok) throw new Error(result.error);
      form.reset();
      location.replace('/seller/dashboard');
    } catch(error) {
      statusLine.textContent=error.message;
      form.elements.token.value='';
      button.disabled=false;
    }
  });
} else {
  const orders=document.querySelector('#orders');
  async function loadOrders() {
    const response=await fetch('/api/seller/orders');
    if ([401,403].includes(response.status)) return location.replace(signIn);
    if (!response.ok) throw new Error('Could not load orders.');
    const rows=await response.json();
    statusLine.textContent=rows.length?'Showing the latest '+rows.length+' orders.':'No orders yet.';
    orders.replaceChildren();
    for (const order of rows) {
      const article=document.createElement('article');
      for (const text of [order.orderId,new Date(order.createdAt).toLocaleString('en-IN'),order.customer.customerName,'₹'+order.total.toLocaleString('en-IN'),order.status]) {
        const span=document.createElement('span');
        span.textContent=text;
        article.append(span);
      }
      orders.append(article);
    }
  }
  window.addEventListener('pageshow',()=>loadOrders().catch(()=>{statusLine.textContent='Unable to load orders.';}));
  window.addEventListener('pagehide',()=>orders.replaceChildren());
  setInterval(async()=>{
    try {
      const response=await fetch('/api/auth/me');
      if (!response.ok || (await response.json()).role!=='seller') location.replace(signIn);
    } catch {orders.replaceChildren();}
  },60000);
  document.querySelector('#logout').addEventListener('click',async()=>{
    try {
      const response=await fetch('/api/auth/logout',{method:'POST'});
      if (!response.ok) throw new Error();
      location.replace(signIn);
    } catch {statusLine.textContent='Sign out failed. Please retry.';}
  });
}
