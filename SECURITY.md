# Security

This repository is a local signing helper and a mock gateway. It does not connect to a production ledger.

- Sample app ids and secrets in the demo are fake. Do not reuse them anywhere else.
- The mock accepts `http://127.0.0.1` notify and verify URLs so you can test on your own machine. Do not point it at a network you do not control.
- Signature checks use a 300 second window and compare the hex digest in constant time.
- Report problems with the sample code via the public contact page once it is published. Do not send live merchant secrets.
