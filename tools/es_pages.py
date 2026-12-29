"""/es/: the main homeowner guides in Spanish. Called from tools/build-pages.py (es_pages.build(globals())).

Each one is a faithful translation of the English guide with the same slug in EN (same facts, same law links), so
when the English changes, change it here too. The search and the report are in English only, and the pages say so.
"""
import io, os, re

L = 'Código de Negocios y Profesiones'
CSLB = '<a href="https://www.cslb.ca.gov" target="_blank" rel="noopener">cslb.ca.gov</a>'
# (slug, English guide it translates, h1, description, lead, sections, law sections in order, questions)
G = [
    ('verificar-licencia-de-contratista-california', 'check-a-contractor-license-california', 'Cómo verificar la licencia de un contratista en California',
     'Verifique la licencia de un contratista de California en dos minutos y gratis: qué significa activa, qué licencia cubre su trabajo y qué dicen la fianza y el seguro.',
     'Toma dos minutos y es gratis. Hágalo antes de firmar o de dar un anticipo.',
     [('Consiga el número de licencia', ['Pídalo. Los contratistas con licencia tienen que ponerlo en sus anuncios y contratos, así que a nadie serio le molesta.', '¿No tiene el número? Busque el nombre de la empresa en <a href="/check.html">nuestra verificación de contratistas</a> o en el sitio del estado, ' + CSLB + '.']),
      ('Fíjese en cuatro cosas', ['<b>Estado.</b> Debe decir activa (<i>active</i>). Vencida o suspendida quiere decir que hoy no puede hacer el trabajo legalmente.', '<b>Nombre.</b> La empresa de la licencia debe ser la misma de su cotización. Si no coincide, pregunte por qué.', '<b>Clasificación.</b> La C-39 cubre techos, la C-10 electricidad, la C-36 plomería y la C-20 calefacción y aire acondicionado. Un contratista general clase B dirige trabajos con varios oficios. <a href="/licenses/">Todos los tipos de licencia</a> (en inglés).', '<b>Fianza y seguro de compensación laboral.</b> Los dos aparecen en el registro. <a href="/es/fianza-y-seguro-de-contratista/">Qué significan para usted</a>.']),
      ('Cuándo no hace falta licencia', ['Los trabajos chicos de menos de $1,000 en total se pueden hacer sin licencia, pero solo si no necesitan permiso de construcción y la persona no tiene ayudantes ni se anuncia como contratista. Dividir un trabajo grande en cobros chicos no cuenta. (%s)']),
      ('Después, mire su trabajo', ['La licencia dice que tiene permiso para trabajar. Los permisos de construcción muestran lo que de verdad ha hecho. <a href="/ca/contractors/">Vea contratistas con permisos registrados</a> (en inglés).'])], ['7048'],
     [('¿Es gratis verificar una licencia?', 'Sí, en el sitio del estado y en BuilderPro. No necesita cuenta.'), ('¿Qué significa "suspendida"?', 'Que el estado puso la licencia en pausa. Las razones más comunes son una fianza vencida o que falta el seguro de compensación laboral. No puede aceptar trabajos hasta arreglarlo.')]),
    ('anticipo-contratista-california', 'contractor-down-payment-california', '¿Cuánto puede pedir de anticipo un contratista en California?',
     'En California el anticipo para mejoras del hogar no puede pasar del 10% del precio o de $1,000, lo que sea menos. Cómo funciona la regla, con ejemplos.',
     'En un trabajo de mejoras del hogar, lo más que pueden pedirle por adelantado es $1,000 o el 10% del precio del contrato, lo que sea menos.',
     [('Lo que eso significa en dólares', ['Un trabajo de $5,000: el 10% es $500, así que $500 es lo máximo.', 'Un trabajo de $10,000: el 10% es $1,000, así que $1,000 es lo máximo.', 'Una remodelación de $60,000: siguen siendo $1,000.']),
      ('Después del anticipo', ['Los pagos van siguiendo el trabajo. La ley dice que un contratista no puede cobrar por trabajo que todavía no está hecho ni por materiales que no se han entregado.', 'Su contrato debe decir cada pago: cuánto es y qué tiene que estar terminado antes. (%s)']),
      ('Si le piden más', ['Muéstreles la regla y pida que cambien el contrato. Muchos lo hacen.', 'Si no quieren, busque a otro. Un anticipo que no puede recuperar es su mayor riesgo.', 'Puede reportarlo a la junta estatal de licencias en ' + CSLB + '.'])], ['7159'],
     [('¿Los materiales de pedido especial cambian el límite?', 'El límite del anticipo es el mismo. Los materiales se pueden cobrar cuando ya fueron entregados.'), ('¿Hay excepciones?', 'Unos pocos contratistas registran con el estado una fianza especial que les permite pedir más. Aparece en el registro de su licencia, así que revise ahí primero.')]),
    ('cancelar-contrato-contratista-california', 'cancel-home-improvement-contract-california', '¿Puede cancelar un contrato con un contratista en California?',
     'En California normalmente tiene 3 días hábiles para cancelar un contrato de mejoras del hogar, 5 si tiene 65 años o más y 7 después de un desastre declarado.',
     'Normalmente sí, durante unos días después de firmar. No tiene que dar una razón.',
     [('Cuánto tiempo tiene', ['<b>Tres días hábiles</b> en la mayoría de los contratos de mejoras del hogar.', '<b>Cinco días hábiles</b> si tiene 65 años o más.', '<b>Siete días hábiles</b> cuando el trabajo repara una casa dañada en un desastre declarado. (%s)']),
      ('Cómo cancelar', ['Hágalo por escrito, antes de la medianoche del último día. El contrato debe traer un formulario de aviso de cancelación que puede usar.', 'Guarde una copia y una prueba de cuándo lo envió: una foto, un correo electrónico o un recibo del correo.', 'El contratista tiene que devolverle lo que pagó dentro de los 10 días después de recibir su aviso.']),
      ('Cuándo no aplica', ['Algunas reparaciones urgentes se tratan distinto cuando usted mismo llamó al contratista. La <a href="https://www.cslb.ca.gov/Resources/GuidesAndPublications/HomeImprovementContractsConsumerGuide.pdf" target="_blank" rel="noopener">guía del estado sobre contratos de mejoras del hogar</a> (en inglés) explica las excepciones.', 'Cuando se acaba el plazo, lo que usted debe depende del contrato. Si el trabajo es grande, hable primero con un abogado.'])], ['7159'],
     [('¿El sábado cuenta como día hábil?', 'Las reglas para contar los días tienen detalles, así que no lo deje para el último momento. Mande su aviso lo antes posible.'), ('¿El contrato tiene que ser por escrito?', 'En trabajos de mejoras del hogar, pida todo por escrito: qué se va a hacer, el precio, las fechas y el calendario de pagos.')]),
    ('fianza-y-seguro-de-contratista', 'contractor-bond-and-workers-comp', 'La fianza y el seguro de compensación laboral de un contratista: qué significan para usted',
     'Qué cubre la fianza de $25,000 de un contratista de California, por qué importa el seguro de compensación laboral en su casa y qué significa "exento" en una licencia.',
     'Dos renglones del registro de una licencia que es fácil pasar por alto. Esto es lo que cada uno hace por usted.',
     [('La fianza', ['Todo contratista con licencia en California tiene que mantener una fianza (<i>bond</i>) de $25,000 registrada. (%s)', 'No es un seguro para su proyecto. Es una cantidad limitada de dinero que pueden reclamar las personas perjudicadas cuando un contratista viola la ley de licencias, y todos comparten los mismos $25,000.', 'Tómela como un mínimo, no como protección para una remodelación de $100,000.']),
      ('Seguro de compensación laboral', ['Paga cuando un trabajador se lastima en el trabajo (<i>workers\' comp</i>). Sin ese seguro, un accidente en su casa puede volverse problema suyo.', 'Los contratistas de concreto, calefacción y aire acondicionado, asbesto, techos y servicio de árboles deben tenerlo aunque no tengan empleados.', 'Los demás pueden declararse exentos cuando no tienen empleados. El estado planea terminar esa exención el 1 de enero de 2028. (%s)']),
      ('Si el registro dice exento', ['Quiere decir que le dijo al estado que trabaja solo.', 'Pregunte quién va a estar en su casa. Si llega una cuadrilla, pida ver un certificado vigente de compensación laboral.']),
      ('Pida también el seguro de responsabilidad civil', ['El seguro de responsabilidad civil (<i>general liability</i>) cubre daños a su casa. No aparece en la mayoría de los registros de licencia, así que pida un certificado de su aseguradora.'])], ['7071.6', '7125'],
     [('¿Dónde veo esto de un contratista?', 'Búsquelo en <a href="/check.html">la verificación de BuilderPro</a> y abra el reporte (en inglés). La aseguradora y la compañía de la fianza aparecen cuando el estado las tiene.'), ('¿Una licencia activa quiere decir que está asegurado?', 'No del todo. Quiere decir que la fianza está registrada y que el seguro de compensación laboral está registrado o que pidió la exención. El seguro de responsabilidad civil es aparte.')]),
    ('contratista-sin-licencia-california', 'hired-unlicensed-contractor-california', '¿Contrató a un contratista sin licencia en California? Conozca sus derechos',
     'En California un contratista sin licencia normalmente no puede demandarle para cobrar, y usted quizá pueda recuperar su dinero. Las reglas, la excepción de $1,000 y el plazo.',
     'En la mayoría de los trabajos en casas, quien necesitaba licencia y no la tenía no puede demandarle para cobrar, y usted puede demandar para recuperar lo que pagó.',
     [('Lo que dice la ley', ['Trabajar como contratista sin licencia es un delito, a menos que aplique una excepción. El cliente cuenta como víctima, aunque lo supiera. (%s)', 'No pueden demandar para cobrar si no tuvieron licencia durante todo el tiempo que hicieron el trabajo. (%s)', 'Usted puede demandar para recuperar todo lo que les pagó. Eso está en la misma ley.']),
      ('El plazo es corto', ['Una decisión de un tribunal de apelaciones de 2020 les dio a los clientes un año, contado desde que el contratista terminó o dejó el trabajo. Si hay mucho dinero de por medio, hable pronto con un abogado.', 'Una persona puede pedir hasta $12,500 en la <a href="https://selfhelp.courts.ca.gov/small-claims-california" target="_blank" rel="noopener">corte de reclamos menores</a> (en inglés).']),
      ('Cuándo no hace falta licencia', ['Todo el trabajo, mano de obra y materiales, cuesta menos de $1,000, no necesita permiso y no es parte de un trabajo más grande.', 'Además, la persona no puede tener a nadie trabajando con ella en ese trabajo ni anunciarse como contratista. (%s)']),
      ('Qué hacer ahora', ['Busque el nombre y el número en <a href="/check.html">nuestra verificación de contratistas</a>. Una licencia que es de otra persona, o que ya venció, importa igual que no tener ninguna.', 'Deje de pagar y guarde todos los mensajes, recibos y fotos.', 'Repórtelo en ' + CSLB + '.'])], ['7028', '7031', '7048'],
     [('¿Y si su licencia venció a la mitad del trabajo?', 'La ley pregunta si tuvo licencia durante todo el tiempo que hizo el trabajo, pero los tribunales pueden perdonar algunos lapsos cortos. Pregunte a un abogado sobre sus fechas.'), ('¿Cambió esta ley en 2027?', 'Un cambio que empieza el 1 de enero de 2027 suaviza la regla para proyectos públicos, comerciales y residenciales más grandes, y para algunas viviendas compartidas como los condominios. Los despachos de abogados que lo revisaron dicen que los proyectos chicos en casas siguen con la regla anterior.')]),
    ('contratista-de-confianza-california', 'is-my-contractor-legit-california', '¿Este contratista es de confianza? 7 cosas que revisar en California',
     'Cómo saber si un contratista es de confianza antes de pagar: 7 revisiones que toman unos 10 minutos, las señales de alerta y una búsqueda de licencias gratis.',
     'Siete revisiones, unos diez minutos. Hágalas antes de dar un anticipo.',
     [('Las 7 revisiones', ['<b>La licencia está activa.</b> Búsquela con el cuadro de arriba. No se confíe de una foto de la credencial.', '<b>El nombre coincide.</b> La licencia, la cotización y el nombre al que paga deben ser la misma empresa.', '<b>Cubre su trabajo.</b> Una licencia de pintor no cubre un techo.', '<b>El seguro de compensación laboral tiene sentido.</b> Si el registro dice que no tiene empleados y llega una cuadrilla, pregunte quién los cubre.', '<b>El anticipo es legal.</b> Como máximo $1,000 o el 10% del precio, lo que sea menos. (%s)', '<b>Está por escrito.</b> Precio, qué se va a hacer, calendario de pagos y fechas de inicio y de terminación. (%s)', '<b>Él saca el permiso.</b> Con su propia licencia, no a nombre de usted.']),
      ('Señales de alerta', ['Precios "solo por hoy", o un camión que "andaba por el vecindario".', 'Solo efectivo, o pagos a una persona en vez de a la empresa.', 'No quiere dar un número de licencia, o el número es de otra persona.', 'Quiere un anticipo grande "para materiales".']),
      ('Si algo no coincide', ['Pregunte. A veces la respuesta es sencilla, como una empresa que cambió de nombre.', 'Si la respuesta no es clara, pida otra cotización. <a href="/ca/">Encuentre contratistas con licencia por ciudad</a> (en inglés).', '¿Ya pagó? Lea <a href="/es/contratista-sin-licencia-california/">qué hacer si no tenía licencia</a>.'])], ['7159.5', '7159'],
     [('¿Una licencia activa quiere decir que trabaja bien?', 'No. Quiere decir que el estado le permite trabajar. Los permisos, los clientes anteriores y las fotos de trabajos recientes le dicen cómo trabaja.'), ('Tiene licencia en otro estado. ¿Está bien?', 'No para trabajar aquí. Necesita una licencia de California, a menos que el trabajo sea tan chico que esté exento.')]),
]
FORM = ('<form class="sq" action="/check.html" method="get" role="search"><span class="ms" aria-hidden="true">search</span><input name="q" required minlength="3" maxlength="80" autocomplete="off" placeholder="Nombre de la empresa o número de licencia" aria-label="Nombre de la empresa o número de licencia"><button type="submit">Verificar</button></form>'
        '<div class="okrow"><span><span class="ms">check</span>Gratis</span><span><span class="ms">check</span>Sin crear cuenta</span></div><p class="note" style="margin-top:10px">El reporte sale en inglés.</p>')
NOTE = 'Revisado en diciembre de 2026 con la ley estatal enlazada arriba (el texto de la ley está en inglés). Es información general, no asesoría legal.'


def build(B):
    E, page, crumb, SITE, ROOT, LAW = B['E'], B['page'], B['crumb'], B['SITE'], B['ROOT'], B['LAW']
    EN = {g[0]: g for g in B['GUIDES']}
    ref = lambda s: '<a href="%s" target="_blank" rel="noopener">%s %s</a>' % (LAW % s, L, s)
    pair = lambda es, en: '<link rel="alternate" hreflang="es" href="%s/%s"><link rel="alternate" hreflang="en" href="%s/%s">' % (SITE, es, SITE, en)

    def fix(path, alt, es):
        """lang and the two-language links, which page() doesn't write"""
        f = os.path.join(ROOT, path); s = io.open(f, encoding='utf-8').read()
        t = re.sub(r'<link rel="alternate" hreflang[^\n]*\n', '', s)
        if es: t = t.replace('<html lang="en">', '<html lang="es">', 1)
        t = t.replace('<link rel="canonical"', alt + '\n<link rel="canonical"', 1)
        if t != s: io.open(f, 'w', encoding='utf-8').write(t)

    made = []
    for slug, en, h1, desc, lead, secs, laws, qa in G:
        assert en in EN and len(secs) == len(EN[en][4]) and list(laws) == list(EN[en][5]) and len(qa) == len(EN[en][6]), slug   # the English guide changed: change this one too
        n = iter(laws); h = ''
        for t, items in secs:
            h += '<h2>%s</h2><ul>%s</ul>' % (E(t), ''.join('<li>%s</li>' % re.sub('%s', lambda m: ref(next(n)), x) for x in items))
        assert next(n, None) is None, slug
        path = 'es/%s/index.html' % slug
        body = ('<section class="hero ph"><div class="wrap"><div class="crumbs"><a href="/">BuilderPro</a> › <a href="/es/">Guías en español</a></div><h1>%s</h1><p class="lead">%s</p>%s'
                '<p class="note" style="margin-top:14px"><a href="/guides/%s/" hreflang="en" lang="en">Read this in English</a></p></div></section>'
                '<section class="sec s0"><div class="wrap narrow prose gd">%s<p class="note">%s</p></div></section>'
                '<section class="sec"><div class="wrap narrow"><h2>Preguntas</h2>%s</div></section>'
                '<section class="sec"><div class="wrap"><h2>Más guías</h2><div class="prs">%s</div></div></section>') % (
                    E(h1), E(lead), FORM, en, h, NOTE, B['faq_html'](qa), ''.join('<a class="pr" href="/es/%s/"><b>%s</b></a>' % (g[0], E(g[2])) for g in G if g[0] != slug))
        made.append(page(path, h1 + ' · BuilderPro', desc, body, kind='more', graph=[crumb([('BuilderPro', '/'), ('Guías en español', '/es/'), (h1, '/es/%s/' % slug)]),
            {'@type': 'Article', 'inLanguage': 'es', 'headline': h1, 'description': desc, 'datePublished': '2026-12-29', 'dateModified': '2026-12-29', 'author': {'@type': 'Organization', 'name': 'BuilderPro', 'url': SITE + '/'},
             'publisher': {'@type': 'Organization', 'name': 'BuilderPro', 'url': SITE + '/'}, 'mainEntityOfPage': SITE + '/es/%s/' % slug}, dict(B['faq_ld'](qa), inLanguage='es')]))
        alt = pair('es/%s/' % slug, 'guides/%s/' % en)
        fix(path, alt, 1); fix('guides/%s/index.html' % en, alt, 0)
    body = ('<section class="hero ph"><div class="wrap"><div class="crumbs"><a href="/">BuilderPro</a> › Guías en español</div><h1>Verifique a un contratista en California</h1>'
            '<p class="lead">Busque su licencia, su seguro, su fianza y sus permisos antes de firmar. Es gratis y no necesita cuenta.</p>%s</div></section>'
            '<section class="sec s0"><div class="wrap"><h2>Guías para contratar a un contratista</h2><p class="sub">Las reglas de California que lo protegen, en palabras sencillas.</p><div class="grid2">%s</div></div></section>') % (
                FORM, ''.join('<div class="card"><h3><a href="/es/%s/">%s</a></h3><p>%s</p></div>' % (g[0], E(g[2]), E(g[3])) for g in G))
    made.append(page('es/index.html', 'Verificar a un contratista en California, gratis · BuilderPro', 'Verifique gratis la licencia, el seguro, la fianza y los permisos de un contratista de California, y lea guías en español sobre anticipos, contratos y sus derechos.', body, kind='more',
                     graph=[crumb([('BuilderPro', '/'), ('Guías en español', '/es/')])]))
    alt = pair('es/', 'guides/'); fix('es/index.html', alt, 1); fix('guides/index.html', alt, 0)
    return made
