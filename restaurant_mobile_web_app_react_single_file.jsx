import React, { useEffect, useState } from "react";

/**
 * Restaurant Mobile Web App — MetaMask-safe, bill-button fixed, bottom-nav app feel
 *
 * Purpose of this rewrite:
 * - The user saw a runtime error: "Failed to connect to MetaMask" coming from the environment.
 *   That error often originates from browser extensions (MetaMask) attempting to inject or connect
 *   to pages. This component never uses any wallet APIs; to make the UI robust we:
 *     1) Add global guards that suppress or filter wallet-related console output and global errors
 *        so extension noise won't break or confuse the app.
 *     2) Override console.error temporarily to filter wallet-related messages (restored on cleanup).
 *     3) Keep all logic local — no calls to window.ethereum or any wallet provider.
 * - Fixed any potential cart/bill issues so the Bills view always reflects the current cart and
 *   the Place Order / Print actions work.
 *
 * This is a single-file React component (drop into CRA/Tailwind project). It intentionally
 * does not integrate with any Web3 provider.
 */

export default function RestaurantApp() {
  const [isAdmin, setIsAdmin] = useState(false);
  const [menu, setMenu] = useState([]);
  const [form, setForm] = useState({ name: "", price: "", category: "Main", image: "" });
  const [cart, setCart] = useState([]);
  const [orders, setOrders] = useState([]);
  const [lastOrder, setLastOrder] = useState(null);
  const [showReceipt, setShowReceipt] = useState(false);
  const [customerName, setCustomerName] = useState("");
  const [taxPercent, setTaxPercent] = useState(5);
  const [isDark, setIsDark] = useState(() => {
    try { return localStorage.getItem("rs_theme") === "dark"; } catch (e) { return false; }
  });
  const [view, setView] = useState("menu"); // menu | orders | bills

  // --- Utility helpers ---
  const safeLoad = (key) => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      console.warn("safeLoad error for", key, e);
      return null;
    }
  };

  const normalizeMenuItem = (m) => {
    if (!m) return { id: Date.now(), name: "", price: 0, category: "Main", image: "" };
    return {
      id: Number(m.id) || Date.now() + Math.floor(Math.random() * 1000),
      name: String(m.name || "").trim(),
      price: Number(m.price) || 0,
      category: String(m.category || "Main"),
      image: String(m.image || ""),
    };
  };

  // --- Global guards to suppress wallet/extension noise ---
  useEffect(() => {
    // Save original console methods so we can restore later
    const origConsoleError = console.error && console.error.bind(console);
    const origConsoleWarn = console.warn && console.warn.bind(console);

    // Wrap console.error and console.warn to filter wallet-related messages
    function shouldSuppressConsole(args) {
      try {
        const joined = args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" ").toLowerCase();
        return joined.includes("metamask") || joined.includes("failed to connect to metamask") || joined.includes("ethereum") || joined.includes("wallet");
      } catch (e) {
        return false;
      }
    }

    console.error = function (...args) {
      if (shouldSuppressConsole(args)) {
        // log a lightweight suppression message (keeps console less noisy)
        origConsoleWarn && origConsoleWarn("[suppressed wallet error]", ...args);
        return;
      }
      origConsoleError && origConsoleError(...args);
    };

    console.warn = function (...args) {
      if (shouldSuppressConsole(args)) {
        // quieter suppression
        return;
      }
      origConsoleWarn && origConsoleWarn(...args);
    };

    // Global unhandled rejection handler — ignore wallet-related ones
    function onUnhandledRejection(ev) {
      try {
        const reason = ev && (ev.reason || ev.detail || ev.message || ev);
        const msg = String(reason ?? "").toLowerCase();
        if (msg.includes("metamask") || msg.includes("ethereum") || msg.includes("wallet") || msg.includes("failed to connect")) {
          // prevent the default logging
          try { ev.preventDefault && ev.preventDefault(); } catch (e) {}
          origConsoleWarn && origConsoleWarn("[suppressed wallet unhandledRejection]", reason);
        }
      } catch (err) {
        // ignore
      }
    }

    // Global window error handler — filter wallet messages
    function onWindowError(ev) {
      try {
        const msg = String(ev && (ev.message || ev.error || "")).toLowerCase();
        if (msg.includes("metamask") || msg.includes("ethereum") || msg.includes("wallet") || msg.includes("failed to connect")) {
          try { ev.preventDefault && ev.preventDefault(); } catch (e) {}
          origConsoleWarn && origConsoleWarn("[suppressed wallet window error]", msg);
          // stop propagation if available
          try { ev.stopImmediatePropagation && ev.stopImmediatePropagation(); } catch (e) {}
          return true;
        }
      } catch (e) {}
      return false; // don't swallow other errors
    }

    window.addEventListener("unhandledrejection", onUnhandledRejection);
    window.addEventListener("error", onWindowError);

    // cleanup: restore original console methods and remove handlers
    return () => {
      try { console.error = origConsoleError; } catch (e) {}
      try { console.warn = origConsoleWarn; } catch (e) {}
      window.removeEventListener("unhandledrejection", onUnhandledRejection);
      window.removeEventListener("error", onWindowError);
    };
  }, []);

  // --- Load persisted state and seed demo items if empty ---
  useEffect(() => {
    const savedMenu = safeLoad("rs_menu_v1");
    if (Array.isArray(savedMenu) && savedMenu.length > 0) {
      setMenu(savedMenu.map(normalizeMenuItem));
    } else {
      const seed = [
        { id: Date.now() + 1, name: "Veg Burger", price: 129, category: "Main", image: "" },
        { id: Date.now() + 2, name: "French Fries", price: 79, category: "Starters", image: "" },
        { id: Date.now() + 3, name: "Cold Coffee", price: 99, category: "Beverage", image: "" },
      ];
      setMenu(seed.map(normalizeMenuItem));
    }

    const savedCart = safeLoad("rs_cart_v1");
    if (Array.isArray(savedCart) && savedCart.length > 0) {
      setCart(savedCart.map((c) => ({ ...normalizeMenuItem(c), qty: Number(c.qty) || 1 })));
    }

    const savedOrders = safeLoad("rs_orders_v1");
    if (Array.isArray(savedOrders) && savedOrders.length > 0) {
      setOrders(savedOrders.map((o) => ({ ...o, subtotal: Number(o.subtotal) || 0, tax: Number(o.tax) || 0, total: Number(o.total) || 0 })));
    }
  }, []);

  // persisters
  useEffect(() => { try { localStorage.setItem("rs_menu_v1", JSON.stringify(menu)); } catch (e) {} }, [menu]);
  useEffect(() => { try { localStorage.setItem("rs_cart_v1", JSON.stringify(cart)); } catch (e) {} }, [cart]);
  useEffect(() => { try { localStorage.setItem("rs_orders_v1", JSON.stringify(orders)); } catch (e) {} }, [orders]);
  useEffect(() => { try { localStorage.setItem("rs_theme", isDark ? "dark" : "light"); } catch (e) {} }, [isDark]);

  // --- Cart / Menu actions ---
  function addMenuItem(e) {
    e && e.preventDefault && e.preventDefault();
    if (!form.name || String(form.name).trim() === "" || form.price === "") return;
    const item = normalizeMenuItem({ ...form, id: Date.now() });
    setMenu((p) => [item, ...p]);
    setForm({ name: "", price: "", category: "Main", image: "" });
  }

  function removeMenuItem(id) {
    setMenu((p) => p.filter((m) => Number(m.id) !== Number(id)));
    setCart((p) => p.filter((c) => Number(c.id) !== Number(id)));
  }

  function addToCart(item) {
    if (!item) return;
    const normalized = normalizeMenuItem(item);
    setCart((prev) => {
      const idx = prev.findIndex((c) => Number(c.id) === Number(normalized.id));
      if (idx > -1) {
        const next = prev.map((c, i) => (i === idx ? { ...c, qty: Number(c.qty || 0) + 1 } : c));
        return next;
      }
      return [{ ...normalized, qty: 1 }, ...prev];
    });
  }

  function changeQty(id, delta) {
    const nid = Number(id);
    setCart((prev) => prev.map((c) => (Number(c.id) === nid ? { ...c, qty: Math.max(0, Number(c.qty || 0) + delta) } : c)).filter((c) => Number(c.qty) > 0));
  }

  function subtotal() { return cart.reduce((s, c) => s + Number(c.price || 0) * Number(c.qty || 0), 0); }
  function taxAmount() { return (subtotal() * (Number(taxPercent) || 0)) / 100; }
  function total() { return subtotal() + taxAmount(); }

  function makeOrderFromCart() {
    const itemsClone = cart.map((c) => ({ ...c }));
    return {
      id: Date.now(),
      items: itemsClone,
      customer: customerName || "Guest",
      subtotal: subtotal(),
      tax: taxAmount(),
      total: total(),
      date: new Date().toISOString(),
    };
  }

  function placeOrder() {
    if (!cart || cart.length === 0) return;
    const newOrder = makeOrderFromCart();
    setOrders((p) => [newOrder, ...p]);
    setLastOrder(newOrder);
    setCart([]);
    setShowReceipt(true);
    setView("orders");
    setCustomerName("");
  }

  function downloadReceipt(order) {
    const o = order || lastOrder;
    if (!o) return;
    try {
      const win = window.open("", "_blank");
      if (!win) { console.warn("Popup blocked"); return; }
      const html = `
        <html><head><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"/><title>Receipt</title>
        <style>body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial;padding:20px}</style></head>
        <body>
          <h2>Receipt</h2>
          <p><strong>Customer:</strong> ${o.customer}</p>
          <table style=\"width:100%\">${o.items.map(i=>`<tr><td>${i.name} x${i.qty}</td><td style=\"text-align:right\">₹${(Number(i.price||0)*Number(i.qty||0)).toFixed(2)}</td></tr>`).join('')}</table>
          <hr>
          <p>Subtotal: ₹${Number(o.subtotal||0).toFixed(2)}</p>
          <p>Tax: ₹${Number(o.tax||0).toFixed(2)}</p>
          <h3>Total: ₹${Number(o.total||0).toFixed(2)}</h3>
          <script>window.print()</script>
        </body></html>
      `;
      win.document.write(html);
      win.document.close();
    } catch (err) {
      console.error("downloadReceipt failed", err);
    }
  }

  function printPreviewFromCart() {
    if (!cart || cart.length === 0) return;
    const preview = makeOrderFromCart();
    try { downloadReceipt(preview); } catch (err) { console.error(err); }
  }

  // UI classes (keeps Tailwind-style class placeholders)
  const rootBg = isDark ? "bg-gradient-to-b from-gray-900 via-gray-800 to-gray-900 text-gray-100" : "bg-gradient-to-b from-white via-gray-50 to-gray-100 text-gray-900";
  const cardBg = isDark ? "bg-gray-800" : "bg-white/80";

  return (
    <div className={`min-h-screen p-4 ${rootBg}`}>
      <div className="max-w-md mx-auto">
        <header className={`flex items-center justify-between mb-4 p-2 rounded-2xl ${cardBg} backdrop-blur-sm`}>
          <div>
            <h1 className="text-2xl font-bold">🍽 Restaurant</h1>
            <p className="text-sm text-gray-400">Mobile billing — Preview</p>
          </div>

          <div className="flex items-center gap-2">
            <button onClick={() => setIsDark((v) => !v)} className="px-3 py-2 rounded-2xl border">{isDark ? "🌞 Light" : "🌙 Dark"}</button>
            <button onClick={() => setIsAdmin((v) => !v)} className="px-3 py-2 bg-yellow-500 text-black font-medium rounded-xl shadow">{isAdmin ? "Customer" : "Admin"}</button>
          </div>
        </header>

        <main>
          {isAdmin ? (
            <section className={`${cardBg} p-4 rounded-2xl mb-4`}> 
              <h2 className="text-lg font-semibold mb-2">Admin — Manage Menu</h2>
              <form onSubmit={addMenuItem} className="space-y-2">
                <input className="w-full p-2 rounded bg-transparent border" placeholder="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                <input type="number" className="w-full p-2 rounded bg-transparent border" placeholder="Price" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} />
                <select className="w-full p-2 rounded bg-transparent border" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                  <option>Main</option>
                  <option>Starters</option>
                  <option>Dessert</option>
                  <option>Beverage</option>
                </select>
                <input className="w-full p-2 rounded bg-transparent border" placeholder="Image URL" value={form.image} onChange={(e) => setForm({ ...form, image: e.target.value })} />
                <div className="flex gap-2">
                  <button className="flex-1 p-2 bg-yellow-500 text-black rounded-2xl">Add Item</button>
                  <button type="button" onClick={() => setMenu([])} className="p-2 border rounded-2xl">Clear All</button>
                </div>
              </form>

              <div className="mt-4 space-y-2">
                {menu.length === 0 && <div className="text-sm text-gray-400">No items yet — add some.</div>}
                {menu.map((m) => (
                  <div key={m.id} className="flex justify-between items-center p-2 bg-transparent rounded-lg border">
                    <div>
                      <div className="font-medium">{m.name}</div>
                      <div className="text-sm text-gray-400">₹{m.price} · {m.category}</div>
                    </div>
                    <div className="flex gap-2">
                      <button onClick={() => addToCart(m)} className="px-3 py-1 bg-yellow-500 rounded-lg">Add to cart</button>
                      <button onClick={() => removeMenuItem(m.id)} className="px-3 py-1 border rounded-lg text-red-400">Delete</button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ) : (
            <section>
              {view === "menu" && (
                <div className={`${cardBg} p-4 rounded-2xl mb-4`}>
                  <h2 className="text-lg font-semibold mb-2">Menu</h2>
                  <div className="grid grid-cols-2 gap-3">
                    {menu.length === 0 && <div className="text-sm text-gray-400 col-span-2">Menu is empty. Ask admin to add items.</div>}
                    {menu.map((m) => (
                      <div key={m.id} className="rounded-xl p-3 shadow-md bg-transparent border">
                        {m.image && <img src={m.image} alt="" className="w-full h-24 object-cover rounded" />}
                        <div className="mt-2 flex justify-between items-center">
                          <div>
                            <div className="font-semibold">{m.name}</div>
                            <div className="text-sm text-gray-400">₹{m.price}</div>
                          </div>
                          <button onClick={() => addToCart(m)} className="bg-yellow-500 text-black px-3 py-1 rounded-lg">+</button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {view === "orders" && (
                <div className={`${cardBg} p-4 rounded-2xl mb-4`}>
                  <h2 className="text-lg font-semibold mb-2">Orders</h2>
                  {orders.length === 0 ? <div className="text-sm text-gray-400">No orders yet.</div> : (
                    <div className="space-y-2">
                      {orders.map((o) => (
                        <div key={o.id} className="p-3 rounded-lg border">
                          <div className="flex justify-between"><div className="font-medium">{o.customer}</div><div>₹{Number(o.total).toFixed(2)}</div></div>
                          <div className="text-xs text-gray-400">{new Date(o.date).toLocaleString()}</div>
                          <div className="mt-2 flex gap-2">
                            <button onClick={() => downloadReceipt(o)} className="px-3 py-1 bg-yellow-500 rounded-lg">Print</button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {view === "bills" && (
                <div className={`${cardBg} p-4 rounded-2xl mb-4`}>
                  <h2 className="text-lg font-semibold mb-2">Bills</h2>

                  {/* If cart has items -> show live bill + place/print actions */}
                  {cart.length > 0 ? (
                    <div>
                      {cart.map((c) => (
                        <div key={c.id} className="flex justify-between items-center p-2 border rounded mb-2">
                          <div>
                            <div className="font-medium">{c.name}</div>
                            <div className="text-sm text-gray-400">₹{c.price} x {c.qty}</div>
                          </div>
                          <div className="flex items-center gap-2">
                            <button onClick={() => changeQty(c.id, -1)} className="px-2">-</button>
                            <div>{c.qty}</div>
                            <button onClick={() => changeQty(c.id, 1)} className="px-2">+</button>
                          </div>
                        </div>
                      ))}

                      <div className="mt-2 border-t pt-2">
                        <div className="flex justify-between"><div>Subtotal</div><div>₹{subtotal().toFixed(2)}</div></div>
                        <div className="flex justify-between"><div>Tax ({taxPercent}%)</div><div>₹{taxAmount().toFixed(2)}</div></div>
                        <div className="flex justify-between font-bold"><div>Total</div><div>₹{total().toFixed(2)}</div></div>
                      </div>

                      <div className="mt-3 flex gap-2">
                        <input placeholder="Customer name (optional)" value={customerName} onChange={(e) => setCustomerName(e.target.value)} className="flex-1 p-2 rounded bg-transparent border" />
                        <button onClick={placeOrder} className="p-2 bg-yellow-500 rounded-2xl">Place Order</button>
                        <button onClick={printPreviewFromCart} className="p-2 border rounded-2xl">Print</button>
                      </div>
                    </div>
                  ) : (
                    // If cart empty -> show last orders or helpful message
                    <div>
                      {orders.length > 0 ? (
                        <div className="space-y-2">
                          {orders.map((o) => (
                            <div key={o.id} className="p-3 rounded-lg border">
                              <div className="flex justify-between"><div className="font-medium">{o.customer}</div><div>₹{Number(o.total).toFixed(2)}</div></div>
                              <div className="text-xs text-gray-400">{new Date(o.date).toLocaleString()}</div>
                              <div className="mt-2 flex gap-2">
                                <button onClick={() => downloadReceipt(o)} className="px-3 py-1 bg-yellow-500 rounded-lg">Print</button>
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="text-sm text-gray-400">No bills yet. Add items to cart from Menu to create a bill.</div>
                      )}
                    </div>
                  )}
                </div>
              )}

            {/* Cart preview always visible here */}
              <div className={`${cardBg} p-4 rounded-2xl mb-20`}> 
                <h2 className="text-lg font-semibold mb-2">Cart</h2>
                {cart.length === 0 ? <p className="text-gray-400">Cart is empty</p> : (
                  <div>
                    {cart.map((c) => (
                      <div key={c.id} className="flex justify-between items-center mb-2">
                        <span>{c.name} x{c.qty}</span>
                        <div>
                          <button onClick={() => changeQty(c.id, -1)} className="px-2">-</button>
                          <button onClick={() => changeQty(c.id, 1)} className="px-2">+</button>
                        </div>
                      </div>
                    ))}
                    <div className="mt-2 border-t border-gray-600 pt-2">
                      <div className="flex justify-between"><span>Subtotal</span><span>₹{subtotal().toFixed(2)}</span></div>
                      <div className="flex justify-between"><span>Tax</span><span>₹{taxAmount().toFixed(2)}</span></div>
                      <div className="flex justify-between font-bold"><span>Total</span><span>₹{total().toFixed(2)}</span></div>
                    </div>
                    <div className="mt-3 flex gap-2">
                      <input placeholder="Customer name (optional)" value={customerName} onChange={(e) => setCustomerName(e.target.value)} className="flex-1 p-2 rounded bg-transparent border" />
                      <button onClick={placeOrder} className="p-2 bg-yellow-500 rounded-2xl">Place Order</button>
                    </div>
                  </div>
                )}
              </div>
            </section>
          )}
        </main>

        {/* Receipt Modal */}
        {showReceipt && (
          <div className="fixed inset-0 bg-black/40 flex items-end md:items-center justify-center p-4">
            <div className="bg-white rounded-2xl w-full max-w-md p-4 shadow-lg">
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-lg font-semibold">Receipt</h3>
                <button onClick={() => setShowReceipt(false)} className="p-1 rounded">✕</button>
              </div>

              {lastOrder ? (
                <div>
                  <div className="text-sm text-gray-600 mb-2">Customer: {lastOrder.customer}</div>
                  <div className="space-y-2">
                    {lastOrder.items.map((i, idx) => (
                      <div key={idx} className="flex justify-between"><div>{i.name} x{i.qty}</div><div>₹{(Number(i.price) * Number(i.qty)).toFixed(2)}</div></div>
                    ))}

                    <div className="mt-2 border-t pt-2">
                      <div className="flex justify-between"><div>Subtotal</div><div>₹{Number(lastOrder.subtotal).toFixed(2)}</div></div>
                      <div className="flex justify-between"><div>Tax</div><div>₹{Number(lastOrder.tax).toFixed(2)}</div></div>
                      <div className="flex justify-between font-bold"><div>Total</div><div>₹{Number(lastOrder.total).toFixed(2)}</div></div>
                    </div>

                    <div className="mt-3 flex gap-2">
                      <button onClick={() => { downloadReceipt(lastOrder); setShowReceipt(false); }} className="flex-1 p-3 bg-emerald-600 text-white rounded-2xl">Print / Save</button>
                      <button onClick={() => setShowReceipt(false)} className="p-3 border rounded-2xl">Close</button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="text-sm text-gray-600">Order placed — check Orders tab.</div>
              )}
            </div>
          </div>
        )}

        {/* Bottom navigation */}
        <nav className={`fixed left-0 right-0 bottom-0 p-2 ${cardBg} backdrop-blur-sm`}>
          <div className="max-w-md mx-auto flex justify-around">
            <button onClick={() => setView("menu")} className={`flex-1 p-3 rounded-2xl ${view === "menu" ? "bg-yellow-500 text-black" : ""}`}>📋 Menu</button>
            <button onClick={() => setView("orders")} className={`flex-1 p-3 rounded-2xl ${view === "orders" ? "bg-yellow-500 text-black" : ""}`}>🧾 Orders</button>
            <button onClick={() => setView("bills")} className={`flex-1 p-3 rounded-2xl ${view === "bills" ? "bg-yellow-500 text-black" : ""}`}>💳 Bills</button>
          </div>
        </nav>

        <footer className={`mt-4 p-3 rounded-2xl ${cardBg} text-center text-sm text-gray-400`}>Built with ❤️ — Mobile-friendly demo</footer>
      </div>
    </div>
  );
}
