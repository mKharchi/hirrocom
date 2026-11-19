the obvious models are the user model wiuth its two types admin and commercials may use the ademin as a single user and the customer, we also have the product model aénd the order model, may add a notoification model

// heidisql
 
// the admin creates the users les commerciaux and assigns them credentials he also creates the products and add them, while the commercials create orders the admin can see the added orders and can export them as xls files;

AD%MIN
    created users
    ADDED PRODUCTS


COMMERCIAL
    ORDERS

PRODUCT
    ID
    NAME 
    PICTURE 
    PRICE
    etat dispo / non dispo

ORDER

    {PRODUCT_ID, quantity} []
    TOTAL PRICE 
    credentials of client
        name 
        phone
        willaya 
        commune



