import { prisma } from "../config/db.js";

// Create a new product catalog item (Enforces Category first + Auto-generates sequential SKU)
export const createProduct = async (req, res) => {
  const {
    categoryId,
    name,
    description,
    color,
    price,
    costPrice,
    quantityInStock,
    reorderLevel,
  } = req.body;

  if (!categoryId) {
    return res.status(400).json({ message: "Category must be selected first." });
  }

  try {
    // 1. Atomically increment productSequence on the Category (no $transaction wrapper needed)
    const category = await prisma.category.update({
      where: { id: categoryId },
      data: { productSequence: { increment: 1 } },
    });

    const catCode =
      category.code ||
      category.name
        .replace(/[^a-zA-Z]/g, "")
        .slice(0, 4)
        .toUpperCase()
        .padEnd(3, "X");

    // 2. Auto-generate sequential ID (e.g., PETS-0001) into `sku`
    const paddedNumber = String(category.productSequence).padStart(4, "0");
    const generatedSku = `${catCode}-${paddedNumber}`;

    // 3. Create Product
    const newProduct = await prisma.product.create({
      data: {
        sku: generatedSku,
        name,
        description,
        color,
        categoryId,
        price: parseFloat(price) || 0,
        costPrice: parseFloat(costPrice) || 0,
        quantityInStock: parseInt(quantityInStock) || 0,
        reorderLevel: parseInt(reorderLevel) || 10,
      },
      include: { category: true },
    });

    // 4. Record initial stock in StockMovementLog for audit trail
    if (newProduct.quantityInStock > 0) {
      await prisma.stockMovementLog.create({
        data: {
          productId: newProduct.id,
          userId: req.user?.id || null,
          quantityChanged: newProduct.quantityInStock,
          reason: "Initial Stock",
        },
      });
    }

    res.status(201).json({ message: "Product created", product: newProduct });
  } catch (error) {
    res.status(500).json({ message: "Product creation failed", error: error.message });
  }
};

// Retrieve all products with optional filters
export const getAllProducts = async (req, res) => {
  const { categoryId, search } = req.query;
  try {
    const products = await prisma.product.findMany({
      where: {
        AND: [
          categoryId ? { categoryId } : {},
          search
            ? {
                OR: [
                  { name: { contains: search, mode: "insensitive" } },
                  { sku: { contains: search, mode: "insensitive" } },
                ],
              }
            : {},
        ],
      },
      include: { category: { select: { name: true, code: true } } },
      orderBy: { createdAt: "desc" },
    });
    res.status(200).json(products);
  } catch (error) {
    res.status(500).json({ message: "Failed to retrieve products", error: error.message });
  }
};

// Get low-stock items across the inventory system (MongoDB-compatible)
export const getLowStockProducts = async (req, res) => {
  try {
    const allProducts = await prisma.product.findMany({
      include: { category: { select: { name: true, code: true } } },
    });
    const lowStockItems = allProducts.filter(
      (p) => p.quantityInStock <= p.reorderLevel
    );

    res.status(200).json(lowStockItems);
  } catch (error) {
    res.status(500).json({ message: "Failed to load low-stock alerts", error: error.message });
  }
};

// Get a single product details
export const getProductById = async (req, res) => {
  try {
    const product = await prisma.product.findUnique({
      where: { id: req.params.id },
      include: { category: true },
    });
    if (!product) return res.status(404).json({ message: "Product not found" });
    res.status(200).json(product);
  } catch (error) {
    res.status(500).json({ message: "Error fetching product details", error: error.message });
  }
};

// Update an existing product (Protects auto-generated sku from manual overwrite)
export const updateProduct = async (req, res) => {
  try {
    const { sku, id, createdAt, updatedAt, ...safeUpdateData } = req.body;

    const product = await prisma.product.update({
      where: { id: req.params.id },
      data: safeUpdateData,
      include: { category: true },
    });
    res.status(200).json({ message: "Product updated smoothly", product });
  } catch (error) {
    res.status(500).json({ message: "Update transaction failed", error: error.message });
  }
};

// Delete a product
export const deleteProduct = async (req, res) => {
  try {
    await prisma.product.delete({ where: { id: req.params.id } });
    res.status(200).json({ message: "Product deleted successfully from system" });
  } catch (error) {
    res.status(500).json({ message: "Deletion transaction failed", error: error.message });
  }
};

// Category Controllers (Auto-generates unique Category Code from name)
export const createCategory = async (req, res) => {
  const { name, description } = req.body;
  try {
    if (!name || !name.trim()) {
      return res.status(400).json({ message: "Category name is required" });
    }

    // Generate 4-letter uppercase code (e.g., "Electronics" -> "ELEC")
    const baseCode = name
      .replace(/[^a-zA-Z]/g, "")
      .slice(0, 4)
      .toUpperCase()
      .padEnd(3, "X");

    let code = baseCode;
    let counter = 1;
    while (await prisma.category.findUnique({ where: { code } })) {
      code = `${baseCode}${counter}`;
      counter++;
    }

    const category = await prisma.category.create({
      data: { name: name.trim(), code, description },
    });
    res.status(201).json({ message: "Category registered", category });
  } catch (error) {
    res.status(500).json({ message: "Category creation failed", error: error.message });
  }
};

export const getCategories = async (req, res) => {
  try {
    const categories = await prisma.category.findMany({
      include: { _count: { select: { products: true } } },
      orderBy: { createdAt: "desc" },
    });
    res.status(200).json(categories);
  } catch (error) {
    res.status(500).json({ message: "Error loading categories", error: error.message });
  }
};
