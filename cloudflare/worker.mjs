import products from "../data/products.json" with { type: "json" };
import reviews from "../data/reviews.json" with { type: "json" };

export default {
  fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (!pathname.startsWith("/api/")) return env.ASSETS.fetch(request);

    if (request.method === "GET") {
      if (pathname === "/api/health") return Response.json({ status: "ok", service: "kage-api" });
      if (pathname === "/api/products") return Response.json(products);

      const productPath = /^\/api\/products\/(\d+)(\/reviews)?$/.exec(pathname);
      if (productPath) {
        const productId = Number(productPath[1]);
        if (productPath[2]) return Response.json(reviews.filter((review) => review.productId === productId));
        const product = products.find((entry) => entry.id === productId);
        if (product) return Response.json(product);
        return Response.json({ error: "Product not found." }, { status: 404 });
      }
    }

    return Response.json({ error: "This feature is unavailable in the storefront preview." }, { status: 403 });
  },
};
