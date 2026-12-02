import { Router } from "express";
import { auth_middleware } from "../middlewares/authMiddleware.js";
import {
  createSalesOrder,
  getAllSalesOrders,
  getSalesOrderById,
  updateSalesOrderStatus,
  getSalesAuditReport,
} from "../controllers/salesControllers.js";

export const salesRoutes = Router();

salesRoutes.get("/audit-report", auth_middleware, getSalesAuditReport);

salesRoutes.route("/")
  .get(auth_middleware, getAllSalesOrders)
  .post(auth_middleware, createSalesOrder);

salesRoutes.get("/:id", auth_middleware, getSalesOrderById);
salesRoutes.patch("/:id/status", auth_middleware, updateSalesOrderStatus);
