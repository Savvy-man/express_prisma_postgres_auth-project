import { Router } from "express";
import { auth_middleware } from "../middlewares/authMiddleware.js";
import {
  createProduct,
  getAllProducts,
  getLowStockProducts,
  getProductById,
  updateProduct,
  deleteProduct,
  createCategory,
  getCategories,
} from "../controllers/productController.js";

export const productRoutes = Router();

// 1. Static & Category subroutes MUST sit above /:id to prevent parameter conflicts
productRoutes.get("/low-stock", auth_middleware, getLowStockProducts);
productRoutes.get("/categories/all", auth_middleware, getCategories);
productRoutes.post("/categories/create", auth_middleware, createCategory);

// 2. Collection routes
productRoutes.route("/")
  .get(auth_middleware, getAllProducts)
  .post(auth_middleware, createProduct); // Added auth_middleware so StockMovementLog records req.user.id

// 3. Dynamic ID routes at the bottom
productRoutes.route("/:id")
  .get(auth_middleware, getProductById)
  .put(auth_middleware, updateProduct)
  .delete(auth_middleware, deleteProduct);
