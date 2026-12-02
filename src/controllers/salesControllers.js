import { prisma } from "../config/db.js";

// Process a new custom outbound Sales Order (Decrements Stock & Logs Actions)
export const createSalesOrder = async (req, res) => {
  const {
    customerName, // Backward compatibility if frontend still sends customerName
    customerNameLabel,
    customerPhoneLabel,
    customerEmailLabel,
    customerAddressLabel,
    status,
    items, // items: [{ productId, quantitySold, unitPrice }]
  } = req.body;

  const resolvedCustomerName = customerNameLabel || customerName;

  try {
    if (!resolvedCustomerName) {
      return res.status(400).json({ message: "Customer Name label is required" });
    }

    if (!items || items.length === 0) {
      return res.status(400).json({ message: "Sales order must contain at least one item" });
    }

    // Wrap the entire sales process inside a transaction to prevent race conditions or partial updates
    const order = await prisma.$transaction(async (tx) => {
      let cumulativeTotal = 0;

      // 1. Verify availability for all line items first
      for (const item of items) {
        const targetProduct = await tx.product.findUnique({
          where: { id: item.productId },
        });

        if (!targetProduct) {
          throw new Error(`Product ID ${item.productId} not found in database`);
        }

        if (targetProduct.quantityInStock < item.quantitySold) {
          throw new Error(
            `Insufficient stock for product "${targetProduct.name}". Available: ${targetProduct.quantityInStock}, Requested: ${item.quantitySold}`
          );
        }

        cumulativeTotal += parseInt(item.quantitySold) * parseFloat(item.unitPrice);
      }

      // 2. Create the Sales Order with Labeled Customer Details
      const salesOrder = await tx.salesOrder.create({
        data: {
          customerNameLabel: resolvedCustomerName,
          customerPhoneLabel: customerPhoneLabel || null,
          customerEmailLabel: customerEmailLabel || null,
          customerAddressLabel: customerAddressLabel || null,
            status: status || "Processing",
          totalAmount: cumulativeTotal,
          items: {
            create: items.map((item) => ({
              productId: item.productId,
              quantitySold: parseInt(item.quantitySold),
              unitPrice: parseFloat(item.unitPrice),
            })),
          },
        },
        include: { items: true },
      });

      // 3. Deduct stock numbers and append logs to the historical log tracker
      for (const item of items) {
        await tx.product.update({
          where: { id: item.productId },
          data: {
            quantityInStock: { decrement: parseInt(item.quantitySold) },
          },
        });

        await tx.stockMovementLog.create({
          data: {
            productId: item.productId,
            userId: req.user?.id || null,
            quantityChanged: -parseInt(item.quantitySold),
            reason: "Sale",
          },
        });
      }

      return salesOrder;
    } , {
      maxWait: 10000, // Wait up to 10s for Neon pooler to wake up
      timeout: 15000, // Allow up to 15s for the transaction to finish
    });

    res.status(201).json({
      message: "Sales order logged successfully. Stock decremented.",
      order,
    });
  } catch (error) {
    res.status(400).json({ message: "Transaction aborted", error: error.message });
  }
};

// Fetch list of complete sales histories
export const getAllSalesOrders = async (req, res) => {
  try {
    const history = await prisma.salesOrder.findMany({
      include: {
        items: {
          include: {
            product: {
              select: { name: true, sku: true, color: true, description: true },
            },
          },
        },
      },
      orderBy: { orderDate: "desc" },
    });

    // Include customerName alias so any existing frontend table continues working smoothly
    const formattedHistory = history.map((order) => ({
      ...order,
      customerName: order.customerNameLabel,
    }));

    res.status(200).json(formattedHistory);
  } catch (error) {
    res.status(500).json({ message: "Failed to fetch sales history", error: error.message });
  }
};

// Update status flags (e.g. Shipped, Delivered, Cancelled)
export const updateSalesOrderStatus = async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;
  try {
    const updated = await prisma.salesOrder.update({
      where: { id },
      data: { status },
    });
    res.status(200).json({ message: `Sales order state updated to ${status}`, updated });
  } catch (error) {
    res.status(500).json({ message: "Failed to modify order status", error: error.message });
  }
};

// Generated Report with Customer Labels, Category Codes, Auto-IDs & Audit Trail Timestamps
export const getSalesAuditReport = async (req, res) => {
  try {
    const orders = await prisma.salesOrder.findMany({
      include: {
        items: {
          include: {
            product: {
              include: { category: true },
            },
          },
        },
      },
      orderBy: { orderDate: "desc" },
    });

    const formatTimestamp = (dateValue) => {
      if (!dateValue) return "N/A";
      return new Date(dateValue).toLocaleString("en-NG", {
        dateStyle: "medium",
        timeStyle: "medium", // Includes hours, minutes, and seconds for audit precision
      });
    };

    const reportGeneratedAt = formatTimestamp(new Date());

    const formattedReport = orders.map((order) => ({
      auditTrail: {
        orderId: order.id,
        recordedTimestamp: formatTimestamp(order.orderDate),
        lastModifiedTimestamp: formatTimestamp(order.updatedAt),
        rawCreatedAtISO: order.orderDate,
        rawUpdatedAtISO: order.updatedAt,
        reportGeneratedTimestamp: reportGeneratedAt,
        status: order.status,
      },
      customerDetails: {
        "Customer Name": order.customerNameLabel,
        "Phone Number": order.customerPhoneLabel || "N/A",
        "Email Address": order.customerEmailLabel || "N/A",
        "Delivery Address": order.customerAddressLabel || "N/A",
      },
      items: order.items.map((item) => ({
        generatedProductId: item.product.sku,
        categoryCode: item.product.category?.code || "N/A",
        categoryName: item.product.category?.name || "Uncategorized",
        productTitle: item.product.name,
        description: item.product.description || "",
        color: item.product.color || "N/A",
        quantitySold: item.quantitySold,
        unitPrice: item.unitPrice,
      })),
      totalAmount: order.totalAmount,
    }));

    res.status(200).json({
      reportGeneratedAt,
      totalOrders: formattedReport.length,
      report: formattedReport,
    });
  } catch (error) {
    res.status(500).json({ message: "Error generating audit report", error: error.message });
  }
};

// Fetch a single sales order for the Generated Invoice / Audit Report
export const getSalesOrderById = async (req, res) => {
  try {
    const order = await prisma.salesOrder.findUnique({
      where: { id: req.params.id },
      include: {
        items: {
          include: {
            product: {
              select: {
                name: true,
                sku: true,
                color: true,
                description: true,
                category: { select: { name: true, code: true } },
              },
            },
          },
        },
      },
    });

    if (!order) {
      return res.status(404).json({ message: "Sales order not found" });
    }

    res.status(200).json({
      ...order,
      customerName: order.customerNameLabel,
    });
  } catch (error) {
    res.status(500).json({ message: "Failed to load invoice details", error: error.message });
  }
};
