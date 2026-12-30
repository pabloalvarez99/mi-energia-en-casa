# Mi Energía en Casa

Aplicación web para estimar el consumo eléctrico de un hogar en Chile y el ahorro posible, en pesos chilenos.

Es un proyecto independiente: no es una plataforma oficial ni tiene relación con el Estado. Las tarifas por región son referencias antiguas, más bajas que las de 2026: escribe el valor del kWh de tu boleta para que el costo sirva. Las emisiones usan el promedio de 2024 del Sistema Eléctrico Nacional según Cochilco (0,2017 kg de CO₂ por kWh).

## Qué hace

- Calcula el consumo y el costo por electrodoméstico.
- Usa el valor del kWh de tu boleta o, si falta, una referencia de tu región.
- Simula ahorros y el tiempo de recuperación de una inversión.
- Guarda escenarios en el navegador; Firebase es opcional, y si lo activas los guarda por RUT: protege esos datos con reglas de acceso antes de publicarlo.

## Cómo ejecutarla

```bash
npm install
npm run dev
```

Abre http://localhost:3000. Las pruebas corren con `npm test` (Node 22.18 o posterior).

## Licencia

MIT. Ver [LICENSE](LICENSE).
