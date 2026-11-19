# Functionalities by User Role

## Purpose

This application is an internal sales and order-management tool. Commercial users record orders on behalf of real clients, while the administrator manages users, products, and all recorded orders.

## Roles

The application has two user roles:

- **Admin**: manages access, the product catalog, and the complete order history.
- **Commercial**: consults available products and creates orders for clients.

## Admin Functionalities

### Authentication and access

- Sign in with administrator credentials.
- Access all administrative pages and all orders.
- Create commercial-user accounts.
- Define the commercial user's name, login credentials, and role.
- Edit, deactivate, or remove a commercial account when needed.

### Product catalog management

- Create a product with its existing product ID, name, picture, and unit price.
- Edit a product's information, including its price and picture.
- Mark a product as available or unavailable.
- View the full product catalog.
- Prevent unavailable products from being added to new orders.

### Order management

- View every order created by every commercial.
- View an order's products, quantities, total price, client information, commercial who created it, and creation date.
- Search and filter orders, for example by date, commercial, client name, phone number, or wilaya.
- Export the displayed order list to an XLS/XLSX file.
- Optionally update an order status later (for example: new, confirmed, delivered, cancelled) if the project introduces order tracking.

## Commercial Functionalities

### Authentication and access

- Sign in using credentials created by the admin.
- Access only commercial pages and their permitted order data.
- Sign out securely.

### Product consultation

- Browse the product catalog.
- See each product's ID, name, picture, price, and availability.
- Search for a product by name or ID.
- Add only available products to an order.

### Order creation

- Start a new order for a real client.
- Add one or more products to the order.
- Set and change the quantity for each selected product.
- Remove a product from an order before submitting it.
- See the unit price, line total, and calculated order total before submission.
- Enter the client's required information:
  - Full name
  - Phone number
  - Wilaya
  - Commune
- Submit the completed order.
- See a confirmation after the order is saved.

### Order history

- View orders that they created.
- Search or filter their own orders.
- View the details of an order they created.

## Shared Business Rules

- Every user must be authenticated before accessing the application.
- A commercial cannot create, edit, or deactivate user accounts.
- A commercial cannot create, edit, or mark products unavailable.
- An order must contain at least one product.
- Each ordered quantity must be greater than zero.
- Only products marked as available can be included in a newly created order.
- The system calculates the order total from the product price and quantity; users should not manually enter it.
- Every order is linked to the commercial who created it.
- Product name and price should be saved on the order line as a historical snapshot, so older orders remain accurate if a product is renamed or its price changes later.

## Possible Future Functionalities

- Notifications when an order is created or its status changes.
- Order-status workflow and delivery follow-up.
- Stock management.
- Dashboard metrics: total orders, sales totals, most ordered products, and performance by commercial.
- Client history based on phone number.
