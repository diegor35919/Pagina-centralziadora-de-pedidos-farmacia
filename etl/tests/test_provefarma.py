"""Stock de Provefarma: solo los productos vigentes se pueden pedir."""

import pytest
from providers.provefarma import stock_vendible


@pytest.mark.parametrize(
    ("fields", "esperado"),
    [
        ({"FS_Status_Code__c": "VIGENT", "FS_Quantity_PSL_Extern__c": "120"}, 120),
        ({"FS_Status_Code__c": "vigent ", "FS_Quantity_PSL_Extern__c": 5.0}, 5),
        # Caso real (Alividol 1 g): 380 en bodega pero bloqueado para la venta.
        ({"FS_Status_Code__c": "NOCOMP", "FS_Quantity_PSL_Extern__c": "380.0"}, 0),
        ({"FS_Status_Code__c": "NOCOMI", "FS_Quantity_PSL_Extern__c": "70"}, 0),
        ({"FS_Quantity_PSL_Extern__c": "50"}, 0),
        # Sin stock externo: usa el interno.
        ({"FS_Status_Code__c": "VIGENT", "FS_Quantity_PSL_Intern__c": "8"}, 8),
        ({"FS_Status_Code__c": "VIGENT", "FS_Quantity_PSL_Extern__c": "-3"}, 0),
        ({"FS_Status_Code__c": "VIGENT", "FS_Quantity_PSL_Extern__c": "n/a"}, 0),
    ],
)
def test_stock_vendible(fields, esperado):
    assert stock_vendible(fields) == esperado
