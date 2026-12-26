# barra-master

Mod de Claude Code que pone una barra encima del cuadro de texto, en la terminal y en la app de escritorio.

- **Anillos:** cuánto llevas lleno de contexto y cuánto has gastado de los límites de 5 horas y de 7 días. Verde hasta el 70 %, ámbar hasta el 90 % y rojo a partir de ahí.
- **Caché:** «caliente» con los minutos que le quedan, o «fría».
- **Master prompt:** reescribe tu borrador para hacerlo más completo y ambicioso y lo deja en el cuadro, sin enviarlo. Después sale **Deshacer**, que devuelve tu texto.

Los números salen de Claude Code y se miran cada 15 segundos sin llamar a ningún modelo. Solo Master prompt llama al modelo: usa el de la sesión y le pasa tu borrador y los últimos 6 mensajes, para que entienda a qué te refieres.

En la terminal: `Ctrl+X` y luego `Tab` para entrar en la barra, y ahí `m` para Master prompt o `u` para Deshacer. Al terminar de reescribir, el teclado vuelve solo al cuadro; para deshacer, entra otra vez en la barra.

## Instalar

En Claude Code, en la terminal:

```
/plugin install barra-master --marketplace Jabisito/barra-master
```

Desde una consola, sin abrir Claude Code:

```
claude plugin install barra-master --marketplace Jabisito/barra-master
```

En la app de escritorio: botón **+** junto al cuadro de texto, **Plugins**, **Add marketplace** con `Jabisito/barra-master` y luego **Add plugin**.

## Probar

Con el repositorio descargado:

```
claude plugin test barra-master
```
