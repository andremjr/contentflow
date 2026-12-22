/* eslint-disable react-refresh/only-export-components */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

export type AppTheme = "light" | "dark";
export type AppLanguage = "pt-BR" | "en" | "es";

export type AppPreferences = {
  theme: AppTheme;
  language: AppLanguage;
  notificationSound: boolean;
  systemNotifications: boolean;
  methodsLibraryView: "methods" | "channels";
};

type PreferencesContextValue = AppPreferences & {
  ready: boolean;
  setTheme: (theme: AppTheme) => void;
  setLanguage: (language: AppLanguage) => void;
  setNotificationSound: (enabled: boolean) => void;
  setSystemNotifications: (enabled: boolean) => void;
  setMethodsLibraryView: (view: AppPreferences["methodsLibraryView"]) => void;
  t: (source: string) => string;
};

const DEFAULT_PREFERENCES: AppPreferences = {
  theme: "dark",
  language: "pt-BR",
  notificationSound: false,
  systemNotifications: false,
  methodsLibraryView: "channels",
};

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

type Translation = [english: string, spanish: string];

const PHRASES: Record<string, Translation> = {
  "Prévia animada do storyboard": [
    "Animated storyboard preview",
    "Vista previa animada del storyboard",
  ],
  "Cenas sincronizadas com a narração, reproduzidas na tela.": [
    "Scenes synced to narration and played on screen.",
    "Escenas sincronizadas con la narración y reproducidas en pantalla.",
  ],
  "Prévia do storyboard indisponível.": [
    "Storyboard preview unavailable.",
    "Vista previa del storyboard no disponible.",
  ],
  "Reproduzir prévia": ["Play preview", "Reproducir vista previa"],
  "Pausar prévia": ["Pause preview", "Pausar vista previa"],
  "Posição da prévia": ["Preview position", "Posición de la vista previa"],
  Cena: ["Scene", "Escena"],
  "Preferências do aplicativo": ["Application preferences", "Preferencias de la aplicación"],
  "Suporte e diagnóstico": ["Support and diagnostics", "Soporte y diagnóstico"],
  "Inclui códigos de erro, etapas, horários e versões técnicas do aplicativo e dos plugins.": [
    "Includes error codes, steps, times and technical versions of the application and plugins.",
    "Incluye códigos de error, etapas, horarios y versiones técnicas de la aplicación y los plugins.",
  ],
  "Registros locais por até 24 horas, com limite de 4 MB. Sem prompts, conteúdo, senhas ou cookies.":
    [
      "Local records for up to 24 hours, limited to 4 MB. No prompts, content, passwords or cookies.",
      "Registros locales por hasta 24 horas, limitados a 4 MB. Sin prompts, contenido, contraseñas ni cookies.",
    ],
  "Exportar diagnóstico": ["Export diagnostics", "Exportar diagnóstico"],
  "Abrir pasta de logs": ["Open logs folder", "Abrir carpeta de registros"],
  "Aguarde…": ["Please wait…", "Espera…"],
  "Disponível no aplicativo instalado ou portátil.": [
    "Available in the installed or portable application.",
    "Disponible en la aplicación instalada o portátil.",
  ],
  "Diagnóstico exportado. Você pode enviar o ZIP ao suporte.": [
    "Diagnostics exported. You can send the ZIP to support.",
    "Diagnóstico exportado. Puedes enviar el ZIP a soporte.",
  ],
  "Não foi possível acessar o diagnóstico. Tente novamente.": [
    "Could not access diagnostics. Please try again.",
    "No se pudo acceder al diagnóstico. Inténtalo de nuevo.",
  ],
  "Dados entre blocos": ["Data between blocks", "Datos entre bloques"],
  "Escolha as entregas anteriores que esta capacidade deve receber.": [
    "Choose the previous deliveries this capability should receive.",
    "Elige las entregas anteriores que debe recibir esta capacidad.",
  ],
  "Sem entrega anterior": ["No previous delivery", "Sin entrega anterior"],
  "Entrada configurada no bloco": [
    "Input configured in the block",
    "Entrada configurada en el bloque",
  ],
  "Usar entrega de": ["Use delivery from", "Usar entrega de"],
  "Disponibilizar entrega": ["Make delivery available", "Habilitar entrega"],
  "Revise o vínculo da entrega no painel do plugin.": [
    "Review the delivery binding in the plugin panel.",
    "Revisa el vínculo de la entrega en el panel del plugin.",
  ],
  "Não é possível remover um bloco com trabalho já iniciado nesta execução.": [
    "A block with work already started in this execution cannot be removed.",
    "No se puede eliminar un bloque con trabajo ya iniciado en esta ejecución.",
  ],
  "A nova ordem do Método interrompe um bloco que já está em execução.": [
    "The new Method order interrupts a block that is already running.",
    "El nuevo orden del Método interrumpe un bloque que ya está en ejecución.",
  ],
  Conteúdo: ["Content", "Contenido"],
  "Tipo de conteúdo": ["Content type", "Tipo de contenido"],
  Quantidade: ["Quantity", "Cantidad"],
  Representação: ["Representation", "Representación"],
  Direto: ["Inline", "Directo"],
  "Direto ou arquivo": ["Inline or file", "Directo o archivo"],
  Um: ["One", "Uno"],
  Vários: ["Many", "Varios"],
  Áudio: ["Audio", "Audio"],
  Vídeo: ["Video", "Vídeo"],
  "Salvando…": ["Saving…", "Guardando…"],
  "Uso da coleção": ["Collection usage", "Uso de la colección"],
  Fixa: ["Fixed", "Fija"],
  Consumível: ["Consumable", "Consumible"],
  Reservado: ["Reserved", "Reservado"],
  Salvo: ["Saved", "Guardado"],
  "Os itens permanecem na coleção após o uso.": [
    "Items remain in the collection after use.",
    "Los elementos permanecen en la colección después de usarlos.",
  ],
  "Os itens são reservados ao escolher e excluídos somente quando o Processo termina. Falha ou cancelamento mantém a reserva até excluir ou reiniciar a execução.":
    [
      "Items are reserved when selected and deleted only when the Process finishes. Failure or cancellation keeps the reservation until the execution is deleted or restarted.",
      "Los elementos se reservan al elegirlos y se eliminan solo cuando termina el Proceso. Un fallo o cancelación mantiene la reserva hasta eliminar o reiniciar la ejecución.",
    ],
  "Importar em lote": ["Bulk import", "Importar en lote"],
  "Preencha as linhas ou importe uma coluna por vez. Revise a ordem antes de salvar.": [
    "Fill in rows or import one column at a time. Review the order before saving.",
    "Completa las filas o importa una columna a la vez. Revisa el orden antes de guardar.",
  ],
  "Preencher por coluna": ["Fill by column", "Completar por columna"],
  Coluna: ["Column", "Columna"],
  "Valores da coluna": ["Column values", "Valores de la columna"],
  "Os arquivos preenchem esta coluna na ordem selecionada, a partir da primeira linha.": [
    "Files fill this column in the selected order, starting at the first row.",
    "Los archivos completan esta columna en el orden seleccionado, desde la primera fila.",
  ],
  "Edite os layouts diretamente nas linhas.": [
    "Edit layouts directly in the rows.",
    "Edita los diseños directamente en las filas.",
  ],
  "Um valor por linha": ["One value per line", "Un valor por fila"],
  "Aplicar à coluna": ["Apply to column", "Aplicar a la columna"],
  Linha: ["Row", "Fila"],
  "Remover linha": ["Remove row", "Eliminar fila"],
  "Adicionar linha": ["Add row", "Agregar fila"],
  "Preencha os campos obrigatórios e corrija os valores antes de importar.": [
    "Fill in required fields and correct values before importing.",
    "Completa los campos obligatorios y corrige los valores antes de importar.",
  ],
  "Importar itens": ["Import items", "Importar elementos"],
  "Lote importado.": ["Batch imported.", "Lote importado."],
  "Não foi possível importar o lote. Revise os campos e tente novamente.": [
    "Could not import the batch. Review the fields and try again.",
    "No se pudo importar el lote. Revisa los campos e inténtalo de nuevo.",
  ],
  "Este item está reservado por outra execução.": [
    "This item is reserved by another execution.",
    "Este elemento está reservado por otra ejecución.",
  ],
  "Esta coleção possui itens reservados.": [
    "This collection contains reserved items.",
    "Esta colección contiene elementos reservados.",
  ],
  "Lote inválido.": ["Invalid batch.", "Lote no válido."],
  "Revise os campos do lote antes de importar.": [
    "Review the batch fields before importing.",
    "Revisa los campos del lote antes de importar.",
  ],
  "Campo desconhecido na coleção.": [
    "Unknown collection field.",
    "Campo desconocido en la colección.",
  ],

  "Sem conexão com o serviço local. Seus dados salvos estão preservados; tentando reconectar…": [
    "No connection to the local service. Your saved data is preserved; trying to reconnect…",
    "Sin conexión con el servicio local. Tus datos guardados están preservados; intentando reconectar…",
  ],
  Orquestrador: ["Orchestrator", "Orquestador"],
  "Centralize as filas de produção dos seus canais em um só lugar.": [
    "Manage your channels' production queues in one place.",
    "Gestiona las colas de producción de tus canales en un solo lugar.",
  ],
  "Canais monitorados": ["Channels monitored", "Canales supervisados"],
  "Filas ativas": ["Active queues", "Colas activas"],
  "Aguardando ação": ["Needs attention", "Requiere atención"],
  "Filas por canal": ["Queues by channel", "Colas por canal"],
  "Escolha um canal para criar, acompanhar ou retomar sua fila.": [
    "Choose a channel to create, monitor, or resume its queue.",
    "Elige un canal para crear, supervisar o reanudar su cola.",
  ],
  "Escolha um canal para acompanhar ou retomar sua fila.": [
    "Choose a channel to monitor or resume its queue.",
    "Elige un canal para supervisar o reanudar su cola.",
  ],
  "Acompanhe, interrompa ou retome a fila deste canal. Novas filas são criadas na produção global acima, com um ou vários canais selecionados.":
    [
      "Monitor, stop, or resume this channel's queue. New queues are created in the global production section above with one or more selected channels.",
      "Supervisa, detén o reanuda la cola de este canal. Las nuevas colas se crean en la producción global de arriba con uno o varios canales seleccionados.",
    ],
  "Esta fila não está ativa no momento.": [
    "This queue is not active right now.",
    "Esta cola no está activa en este momento.",
  ],
  "Este canal ainda não possui histórico de orquestração.": [
    "This channel does not have orchestration history yet.",
    "Este canal aún no tiene historial de orquestación.",
  ],
  "Sem fila": ["No queue", "Sin cola"],
  "Produção e fila deste canal": [
    "Production and queue for this channel",
    "Producción y cola de este canal",
  ],
  "Nenhum canal disponível": ["No channels available", "No hay canales disponibles"],
  "Crie um canal para começar a organizar filas de produção.": [
    "Create a channel to start organizing production queues.",
    "Crea un canal para empezar a organizar colas de producción.",
  ],
  "Nova produção global": ["New global production", "Nueva producción global"],
  "Escolha os canais e quantos vídeos deseja gerar em cada um deles.": [
    "Choose the channels and how many videos you want to generate for each one.",
    "Elige los canales y cuántos videos quieres generar en cada uno.",
  ],
  "Fila em andamento": ["Queue in progress", "Cola en curso"],
  Disponível: ["Available", "Disponible"],
  "Nome base dos projetos": ["Project base name", "Nombre base de los proyectos"],
  "Vídeos por canal": ["Videos per channel", "Videos por canal"],
  "Modo de execução": ["Execution mode", "Modo de ejecución"],
  "Ponta a ponta": ["End to end", "De extremo a extremo"],
  "Iniciando…": ["Starting…", "Iniciando…"],
  "Iniciar produção global": ["Start global production", "Iniciar producción global"],
  "canais selecionados": ["channels selected", "canales seleccionados"],
  "vídeos por canal": ["videos per channel", "videos por canal"],
  "projetos no total": ["projects total", "proyectos en total"],
  "Produção global iniciada": ["Global production started", "Producción global iniciada"],
  "Os projetos foram criados e as filas dos canais selecionados foram iniciadas.": [
    "The projects were created and the selected channel queues were started.",
    "Los proyectos fueron creados y se iniciaron las colas de los canales seleccionados.",
  ],
  "Não foi possível iniciar a produção global": [
    "Could not start global production",
    "No se pudo iniciar la producción global",
  ],
  "Com erro": ["Failed", "Con error"],
  "Lote híbrido": ["Hybrid batch", "Lote híbrido"],
  "Agrupa Tema, Título e Thumbnail quando forem a próxima etapa elegível; os demais processos seguem por projeto.":
    [
      "Groups Theme, Title, and Thumbnail when they are the next eligible stage; the other processes continue per project.",
      "Agrupa Tema, Título y Thumbnail cuando sean la siguiente etapa elegible; los demás procesos continúan por proyecto.",
    ],
  Concluídos: ["Completed", "Completados"],
  Pendentes: ["Pending", "Pendientes"],
  "Falhou no item": ["Failed on item", "Falló en el elemento"],
  "Continuar pendentes": ["Continue pending items", "Continuar pendientes"],
  "Recomeçar tudo": ["Restart all", "Reiniciar todo"],
  "O núcleo preservou os itens concluídos deste lote.": [
    "The core preserved the completed items in this batch.",
    "El núcleo conservó los elementos completados de este lote.",
  ],
  "Itens pendentes preparados para continuar.": [
    "Pending items are ready to continue.",
    "Los elementos pendientes están listos para continuar.",
  ],
  "Item preparado para uma nova tentativa.": [
    "Item prepared for another attempt.",
    "Elemento preparado para un nuevo intento.",
  ],
  "Finalizar com entregas atuais": [
    "Finish with current outputs",
    "Finalizar con las salidas actuales",
  ],
  "Usar entrega atual e continuar": [
    "Use current output and continue",
    "Usar la salida actual y continuar",
  ],
  "Refazer este bloco": ["Rerun this block", "Rehacer este bloque"],
  "Reiniciar processo do zero": ["Restart process from scratch", "Reiniciar proceso desde cero"],
  "O que já foi concluído permanece consolidado. Escolha como continuar.": [
    "Completed work remains consolidated. Choose how to continue.",
    "El trabajo completado permanece consolidado. Elige cómo continuar.",
  ],
  "Não foi possível usar a entrega atual": [
    "Could not use the current output",
    "No se pudo usar la salida actual",
  ],
  "Não foi possível usar a entrega atual.": [
    "Could not use the current output.",
    "No se pudo usar la salida actual.",
  ],
  "Processo concluído com as entregas atuais.": [
    "Process completed with the current outputs.",
    "Proceso completado con las salidas actuales.",
  ],
  "Entrega atual consolidada. O processo continuará.": [
    "Current output consolidated. The process will continue.",
    "Salida actual consolidada. El proceso continuará.",
  ],
  "Bloco preparado para uma nova tentativa.": [
    "Block prepared for another attempt.",
    "Bloque preparado para un nuevo intento.",
  ],
  "Itens da execução": ["Execution items", "Elementos de la ejecución"],
  "Edite, substitua ou arraste os itens para reorganizar a sequência.": [
    "Edit, replace, or drag items to reorder the sequence.",
    "Edita, sustituye o arrastra los elementos para reorganizar la secuencia.",
  ],
  "Ordem dos itens atualizada": ["Item order updated", "Orden de los elementos actualizada"],
  "Não foi possível reorganizar os itens": [
    "Could not reorder the items",
    "No se pudieron reorganizar los elementos",
  ],
  "Edite textos ou substitua mídias sem alterar a posição do item.": [
    "Edit text or replace media without changing the item's position.",
    "Edita textos o sustituye medios sin cambiar la posición del elemento.",
  ],
  "Editar item": ["Edit item", "Editar elemento"],
  "Salvar item": ["Save item", "Guardar elemento"],
  "Substituir arquivo": ["Replace file", "Sustituir archivo"],
  "Regenerar item": ["Regenerate item", "Regenerar elemento"],
  "Item regenerado": ["Item regenerated", "Elemento regenerado"],
  "Selecionar item": ["Select item", "Seleccionar elemento"],
  "Item selecionado": ["Item selected", "Elemento seleccionado"],
  Selecionado: ["Selected", "Seleccionado"],
  "Baixar item": ["Download item", "Descargar elemento"],
  "Não foi possível executar a ação no item": [
    "Could not run the item action",
    "No se pudo ejecutar la acción del elemento",
  ],
  "Use apenas as ações declaradas pelo plugin; arraste para reorganizar a sequência.": [
    "Use only the actions declared by the plugin; drag to reorder the sequence.",
    "Usa solo las acciones declaradas por el plugin; arrastra para reorganizar la secuencia.",
  ],
  "Item atualizado": ["Item updated", "Elemento actualizado"],
  "Apagar Método": ["Delete Method", "Eliminar Método"],
  "Apagar este Método e todos os seus Blocos?": [
    "Delete this Method and all its Blocks?",
    "¿Eliminar este Método y todos sus Bloques?",
  ],
  "O Processo ficará sem Método configurado. Coleções e resultados já produzidos serão preservados.":
    [
      "The Process will have no configured Method. Collections and existing results will be preserved.",
      "El Proceso quedará sin Método configurado. Se conservarán las colecciones y los resultados ya producidos.",
    ],
  "Método apagado.": ["Method deleted.", "Método eliminado."],
  "Não foi possível apagar o Método.": [
    "Could not delete the Method.",
    "No se pudo eliminar el Método.",
  ],
  "Nenhum arquivo selecionado": ["No file selected", "Ningún archivo seleccionado"],
  "Revise os campos do item antes de salvar.": [
    "Review the item fields before saving.",
    "Revisa los campos del elemento antes de guardar.",
  ],
  "Item substituído": ["Item replaced", "Elemento sustituido"],
  "Não foi possível atualizar o item": [
    "Could not update the item",
    "No se pudo actualizar el elemento",
  ],
  "Não foi possível substituir o item": [
    "Could not replace the item",
    "No se pudo sustituir el elemento",
  ],
  "Escolha um arquivo do mesmo tipo de mídia.": [
    "Choose a file with the same media type.",
    "Elige un archivo del mismo tipo de medio.",
  ],
  "Sem resultado materializado.": ["No materialized result.", "Sin resultado materializado."],
  "Ver tentativas anteriores": ["View previous attempts", "Ver intentos anteriores"],
  Tentativa: ["Attempt", "Intento"],
  Pendente: ["Pending", "Pendiente"],
  "Tentar novamente": ["Try again", "Intentar de nuevo"],
  "O que este plugin faz": ["What this plugin does", "Qué hace este plugin"],
  "Recursos disponíveis": ["Available features", "Funciones disponibles"],
  "Detalhes técnicos": ["Technical details", "Detalles técnicos"],
  "Iniciar minimizado": ["Start minimized", "Iniciar minimizado"],
  "Credenciais e conexões": ["Credentials and connections", "Credenciales y conexiones"],
  "Adicione, substitua e organize chaves protegidas no cofre local.": [
    "Add, replace, and organize keys protected in the local vault.",
    "Añade, reemplaza y organiza claves protegidas en el almacén local.",
  ],
  "Carregando conexões...": ["Loading connections...", "Cargando conexiones..."],
  "Nenhuma conexão cadastrada para este plugin.": [
    "No connections registered for this plugin.",
    "No hay conexiones registradas para este plugin.",
  ],
  "Adicionar conexão": ["Add connection", "Añadir conexión"],
  "Preencha somente os provedores que deseja usar. Você pode criar outras conexões, inclusive para adicionar outra chave do mesmo provedor.":
    [
      "Fill in only the providers you want to use. You can create other connections, including another key for the same provider.",
      "Completa solo los proveedores que quieras usar. Puedes crear otras conexiones, incluso para añadir otra clave del mismo proveedor.",
    ],
  "Preencha somente as credenciais necessárias para esta conexão.": [
    "Fill in only the credentials needed for this connection.",
    "Completa solo las credenciales necesarias para esta conexión.",
  ],
  "Nome da conexão": ["Connection name", "Nombre de la conexión"],
  "Ex.: Pexels principal": ["E.g.: Primary Pexels", "Ej.: Pexels principal"],
  "Nova chave (deixe vazio para manter)": [
    "New key (leave blank to keep it)",
    "Nueva clave (déjala en blanco para conservarla)",
  ],
  "Cole a chave para adicionar": ["Paste the key to add it", "Pega la clave para añadirla"],
  "Cole a chave": ["Paste the key", "Pega la clave"],
  "Salvar no cofre local": ["Save to local vault", "Guardar en el almacén local"],
  "Conexão criada": ["Connection created", "Conexión creada"],
  "Conexão atualizada": ["Connection updated", "Conexión actualizada"],
  "As credenciais foram protegidas no cofre do sistema.": [
    "The credentials were protected in the system vault.",
    "Las credenciales se protegieron en el almacén del sistema.",
  ],
  "As novas credenciais foram protegidas no cofre do sistema.": [
    "The new credentials were protected in the system vault.",
    "Las nuevas credenciales se protegieron en el almacén del sistema.",
  ],
  "Não foi possível criar a conexão": [
    "Could not create the connection",
    "No se pudo crear la conexión",
  ],
  "Não foi possível atualizar a conexão": [
    "Could not update the connection",
    "No se pudo actualizar la conexión",
  ],
  "Não foi possível carregar as conexões": [
    "Could not load the connections",
    "No se pudieron cargar las conexiones",
  ],
  "Perfis e contas": ["Profiles and accounts", "Perfiles y cuentas"],
  "Cadastre, prepare e veja onde cada perfil é utilizado.": [
    "Register, prepare, and see where each profile is used.",
    "Registra, prepara y consulta dónde se utiliza cada perfil.",
  ],
  "Nome do novo perfil": ["New profile name", "Nombre del nuevo perfil"],
  "Usar perfil existente": ["Use existing profile", "Usar perfil existente"],
  "Nenhum perfil existente disponível": [
    "No existing profile available",
    "No hay perfiles existentes disponibles",
  ],
  "Adicionar perfil": ["Add profile", "Añadir perfil"],
  "Carregando perfis…": ["Loading profiles…", "Cargando perfiles…"],
  "Identificador local:": ["Local identifier:", "Identificador local:"],
  "Não foi possível carregar os perfis.": [
    "Could not load the profiles.",
    "No se pudieron cargar los perfiles.",
  ],
  "Nenhum perfil vinculado a este plugin.": [
    "No profile is linked to this plugin.",
    "No hay ningún perfil vinculado a este plugin.",
  ],
  "Perfis disponíveis para vincular": [
    "Profiles available to link",
    "Perfiles disponibles para vincular",
  ],
  "Use um perfil global já existente. O vínculo exige confirmação porque a sessão local pode ser compartilhada com outro plugin.":
    [
      "Use an existing global profile. Linking requires confirmation because the local session may be shared with another plugin.",
      "Usa un perfil global existente. El vínculo requiere confirmación porque la sesión local puede compartirse con otro plugin.",
    ],
  "Não há outros perfis globais disponíveis para vincular.": [
    "There are no other global profiles available to link.",
    "No hay otros perfiles globales disponibles para vincular.",
  ],
  "Vincular perfil": ["Link profile", "Vincular perfil"],
  "Perfil vinculado": ["Profile linked", "Perfil vinculado"],
  "A preparação deste plugin continua separada dos outros plugins.": [
    "Preparation for this plugin remains separate from other plugins.",
    "La preparación de este plugin permanece separada de los demás plugins.",
  ],
  "Perfil desvinculado": ["Profile unlinked", "Perfil desvinculado"],
  "O perfil global e a sessão local foram preservados.": [
    "The global profile and local session were preserved.",
    "Se conservaron el perfil global y la sesión local.",
  ],
  "Não foi possível vincular o perfil": [
    "Could not link the profile",
    "No se pudo vincular el perfil",
  ],
  "Não foi possível desvincular o perfil": [
    "Could not unlink the profile",
    "No se pudo desvincular el perfil",
  ],
  "Troque as referências antes de desvincular": [
    "Change the references before unlinking",
    "Cambia las referencias antes de desvincular",
  ],
  "Desvincular deste plugin": ["Unlink from this plugin", "Desvincular de este plugin"],
  "Preparação registrada para este plugin.": [
    "Preparation is recorded for this plugin.",
    "La preparación está registrada para este plugin.",
  ],
  "Ainda não vinculado a outro plugin.": [
    "Not linked to another plugin yet.",
    "Todavía no está vinculado a otro plugin.",
  ],
  "Ative o plugin": ["Enable the plugin", "Activa el plugin"],
  "Este perfil ainda não é utilizado por nenhum Método.": [
    "This profile is not used by any Method yet.",
    "Este perfil todavía no se utiliza en ningún Método.",
  ],
  "Nenhum perfil cadastrado para este plugin.": [
    "No profiles registered for this plugin.",
    "No hay perfiles registrados para este plugin.",
  ],
  "Perfil da conta": ["Account profile", "Perfil de la cuenta"],
  "Interface do plugin": ["Plugin interface", "Interfaz del plugin"],
  "Defina como esta capacidade deve trabalhar neste bloco.": [
    "Define how this capability should work in this block.",
    "Define cómo debe funcionar esta capacidad en este bloque.",
  ],
  "Opções avançadas": ["Advanced options", "Opciones avanzadas"],
  "Selecione um perfil já cadastrado. A preparação e o gerenciamento ficam em Plugins.": [
    "Select an existing profile. Preparation and management are handled in Plugins.",
    "Selecciona un perfil existente. La preparación y la gestión se realizan en Plugins.",
  ],
  "Gerenciar perfis": ["Manage profiles", "Gestionar perfiles"],
  "Selecione o perfil principal": ["Select the primary profile", "Selecciona el perfil principal"],
  "Perfis alternativos": ["Fallback profiles", "Perfiles alternativos"],
  "Em caso de falha, serão tentados na ordem abaixo.": [
    "If it fails, they will be tried in the order below.",
    "Si falla, se probarán en el orden indicado abajo.",
  ],
  "Modo de execução dos perfis": ["Profile execution mode", "Modo de ejecución de perfiles"],
  "Um perfil": ["Single profile", "Un perfil"],
  "Fallback ordenado": ["Ordered fallback", "Respaldo ordenado"],
  "Executar perfis simultaneamente": [
    "Run profiles simultaneously",
    "Ejecutar perfiles simultáneamente",
  ],
  "Perfis simultâneos": ["Simultaneous profiles", "Perfiles simultáneos"],
  "Selecione e ordene os perfis que poderão receber itens desta execução.": [
    "Select and order the profiles that may receive items from this run.",
    "Selecciona y ordena los perfiles que podrán recibir elementos de esta ejecución.",
  ],
  "Máximo de workers": ["Maximum workers", "Máximo de workers"],
  "Workers efetivos": ["Effective workers", "Workers efectivos"],
  "Resumo antes de salvar": ["Summary before saving", "Resumen antes de guardar"],
  "Perfis selecionados": ["Selected profiles", "Perfiles seleccionados"],
  "Ordem dos perfis": ["Profile order", "Orden de los perfiles"],
  "Progresso por perfil": ["Progress by profile", "Progreso por perfil"],
  Perfil: ["Profile", "Perfil"],
  "Progresso do perfil": ["Profile progress", "Progreso del perfil"],
  Ativos: ["Active", "Activos"],
  Falhos: ["Failed", "Fallidos"],
  "Reconciliação necessária": ["Reconciliation required", "Reconciliación necesaria"],
  "Não preparado": ["Not prepared", "No preparado"],
  Ocupado: ["Busy", "Ocupado"],
  "O modo simultâneo exige sessão contínua com correlação incremental compatível.": [
    "Parallel mode requires a continuous session with compatible incremental correlation.",
    "El modo simultáneo requiere una sesión continua con correlación incremental compatible.",
  ],
  "O modo simultâneo só inicia quando a coleção estiver materializada em itens independentes pelo núcleo.":
    [
      "Parallel mode only starts after the core materializes the collection into independent items.",
      "El modo simultáneo solo comienza cuando el núcleo materializa la colección en elementos independientes.",
    ],
  "Um perfil selecionado foi desvinculado deste plugin. Escolha outro perfil antes de executar.": [
    "A selected profile was unlinked from this plugin. Choose another profile before running.",
    "Un perfil seleccionado fue desvinculado de este plugin. Elige otro perfil antes de ejecutar.",
  ],
  "Há perfil selecionado ainda não preparado para este plugin. Prepare-o na Central de Plugins antes de executar.":
    [
      "A selected profile is not prepared for this plugin yet. Prepare it in the Plugin Center before running.",
      "Hay un perfil seleccionado que aún no está preparado para este plugin. Prepáralo en la Central de Plugins antes de ejecutar.",
    ],
  "Há perfil selecionado ocupado por outra execução. Ele ficará indisponível até o lease atual ser liberado.":
    [
      "A selected profile is busy with another run. It will remain unavailable until the current lease is released.",
      "Hay un perfil seleccionado ocupado por otra ejecución. Permanecerá no disponible hasta que se libere el lease actual.",
    ],
  "Coleção distribuída": ["Distributed collection", "Colección distribuida"],
  "Entrega agregada": ["Aggregated output", "Salida agregada"],
  Subir: ["Move up", "Subir"],
  Descer: ["Move down", "Bajar"],
  "Nenhum perfil cadastrado para este plugin. Abra Plugins para adicionar o primeiro.": [
    "No profiles registered for this plugin. Open Plugins to add the first one.",
    "No hay perfiles registrados para este plugin. Abre Plugins para añadir el primero.",
  ],
  "A contagem de validações pendentes aparece sempre no ícone do aplicativo.": [
    "The number of pending validations always appears on the app icon.",
    "El número de validaciones pendientes siempre aparece en el icono de la aplicación.",
  ],
  "A ação ainda não pode ser concluída": [
    "This action cannot be completed yet",
    "Esta acción aún no puede completarse",
  ],
  "A cópia ficará independente do método original.": [
    "The copy will remain independent from the original method.",
    "La copia será independiente del método original.",
  ],
  "A página que você procura não existe ou foi movida.": [
    "The page you're looking for doesn't exist or has been moved.",
    "La página que buscas no existe o fue movida.",
  ],
  "A saída compatível mais recente é conectada automaticamente.": [
    "The latest compatible output is connected automatically.",
    "La salida compatible más reciente se conecta automáticamente.",
  ],
  "A tarefa sai daqui somente depois que o operador conclui a ação.": [
    "The task leaves this list only after the operator completes the action.",
    "La tarea sale de esta lista solo cuando el operador completa la acción.",
  ],
  "Aparência, idioma e notificações": [
    "Appearance, language, and notifications",
    "Apariencia, idioma y notificaciones",
  ],
  "Abrir canal": ["Open channel", "Abrir canal"],
  "Abrir página em uma nova aba": ["Open page in a new tab", "Abrir página en una pestaña nueva"],
  Abrir: ["Open", "Abrir"],
  "Abra uma coleção para consultar ou administrar seus itens.": [
    "Open a collection to browse or manage its items.",
    "Abre una colección para consultar o administrar sus elementos.",
  ],
  Bloco: ["Block", "Bloque"],
  bloco: ["block", "bloque"],
  blocos: ["blocks", "bloques"],
  coleção: ["collection", "colección"],
  coleções: ["collections", "colecciones"],
  Coleções: ["Collections", "Colecciones"],
  de: ["of", "de"],
  e: ["and", "y"],
  inscritos: ["subscribers", "suscriptores"],
  item: ["item", "elemento"],
  itens: ["items", "elementos"],
  permissão: ["permission", "permiso"],
  permissões: ["permissions", "permisos"],
  projeto: ["project", "proyecto"],
  projetos: ["projects", "proyectos"],
  "Voltar para": ["Back to", "Volver a"],
  "Organize as ações na ordem em que devem acontecer em todos os vídeos deste canal.": [
    "Arrange the actions in the order they should happen in every video on this channel.",
    "Organiza las acciones en el orden en que deben ocurrir en todos los videos de este canal.",
  ],
  "Usar da biblioteca": ["Use from library", "Usar de la biblioteca"],
  "Usar sugestão": ["Use suggestion", "Usar sugerencia"],
  "O que esta ação recebe. A saída compatível mais recente é conectada automaticamente.": [
    "What this action receives. The latest compatible output is connected automatically.",
    "Lo que recibe esta acción. La salida compatible más reciente se conecta automáticamente.",
  ],
  "O que esta ação deve entregar para o método continuar.": [
    "What this action must deliver for the method to continue.",
    "Lo que esta acción debe entregar para que el método continúe.",
  ],
  "Informe a chave para validar a conexão e carregar os modelos disponíveis em tempo real. Ela permanece apenas na memória enquanto o aplicativo estiver aberto.":
    [
      "Enter the key to validate the connection and load available models in real time. It remains in memory only while the app is open.",
      "Introduce la clave para validar la conexión y cargar los modelos disponibles en tiempo real. Solo permanece en memoria mientras la aplicación está abierta.",
    ],
  "Plugins ficam separados do núcleo. Todos usam “Instalar uma cópia” ou “Usar pasta ao vivo” para o ContentFlow validar o manifesto, independentemente do autor.":
    [
      "Plugins are kept outside the core. All of them use “Install a copy” or “Use live folder” so ContentFlow can validate the manifest, regardless of the author.",
      "Los plugins están separados del núcleo. Todos usan “Instalar una copia” o “Usar carpeta activa” para que ContentFlow valide el manifiesto, independientemente del autor.",
    ],
  Progresso: ["Progress", "Progreso"],
  Não: ["No", "No"],
  "Sem prazo": ["No deadline", "Sin fecha límite"],
  ativos: ["active", "activos"],
  "@ do canal *": ["Channel @ *", "@ del canal *"],
  "Você também pode colar a URL completa do canal.": [
    "You can also paste the full channel URL.",
    "También puedes pegar la URL completa del canal.",
  ],
  "Informe o @. Nome, inscritos e imagens serão buscados automaticamente.": [
    "Enter the @. Name, subscriber count, and images will be loaded automatically.",
    "Introduce el @. El nombre, los suscriptores y las imágenes se cargarán automáticamente.",
  ],
  "Cor de destaque": ["Accent color", "Color de acento"],
  "1x / semana": ["Once a week", "Una vez por semana"],
  "2x / semana": ["Twice a week", "Dos veces por semana"],
  "3x / semana": ["Three times a week", "Tres veces por semana"],
  Close: ["Close", "Cerrar"],
  "Ação concluída": ["Action completed", "Acción completada"],
  "Ações do canal": ["Channel actions", "Acciones del canal"],
  "Adicionar ao canal": ["Add to channel", "Añadir al canal"],
  "Adicionar campo": ["Add field", "Añadir campo"],
  "Adicionar canal": ["Add channel", "Añadir canal"],
  "Adicionar coleção": ["Add collection", "Añadir colección"],
  "Adicionar item": ["Add item", "Añadir elemento"],
  "Adicionar método a um canal": ["Add method to a channel", "Añadir método a un canal"],
  Adicionar: ["Add", "Añadir"],
  "Aguardando humano": ["Waiting for human", "Esperando intervención humana"],
  "Aguardando revisão": ["Waiting for review", "Esperando revisión"],
  Agora: ["Now", "Ahora"],
  "Aparência e idioma": ["Appearance and language", "Apariencia e idioma"],
  Aparência: ["Appearance", "Apariencia"],
  Aprovado: ["Approved", "Aprobado"],
  Aplicar: ["Apply", "Aplicar cambios"],
  "Arquivar canal": ["Archive channel", "Archivar canal"],
  "Arraste para reorganizar": ["Drag to reorder", "Arrastra para reordenar"],
  "Assets Visuais": ["Visual Assets", "Recursos visuales"],
  "Atualizar modelos": ["Refresh models", "Actualizar modelos"],
  "Atualizar YouTube": ["Refresh YouTube", "Actualizar YouTube"],
  Atualizar: ["Refresh", "Actualizar"],
  "Biblioteca estratégica": ["Strategic library", "Biblioteca estratégica"],
  Biblioteca: ["Library", "Biblioteca"],
  "Bloco validado": ["Validated block", "Bloque validado"],
  Bloqueado: ["Blocked", "Bloqueado"],
  "Buscar por canal, processo ou ação...": [
    "Search by channel, process, or action...",
    "Buscar por canal, proceso o acción...",
  ],
  "Buscar projeto…": ["Search project…", "Buscar proyecto…"],
  "Buscar referências": ["Search references", "Buscar referencias"],
  Buscar: ["Search", "Buscar"],
  "Cada canal é um workspace independente de produção de conteúdo.": [
    "Each channel is an independent content production workspace.",
    "Cada canal es un espacio de trabajo independiente de producción de contenido.",
  ],
  Campo: ["Field", "Campo"],
  "Campos de cada item": ["Fields for each item", "Campos de cada elemento"],
  "Canal protegido": ["Protected channel", "Canal protegido"],
  Canal: ["Channel", "Canal"],
  "Canais com métodos": ["Channels with methods", "Canales con métodos"],
  Canais: ["Channels", "Canales"],
  Cancelar: ["Cancel", "Cancelar"],
  Cards: ["Cards", "Tarjetas"],
  "Carregando seus canais...": ["Loading your channels...", "Cargando tus canales..."],
  "Chave da API da OpenAI": ["OpenAI API key", "Clave de API de OpenAI"],
  Claro: ["Light", "Claro"],
  "Código indisponível para este plugin.": [
    "Code is unavailable for this plugin.",
    "El código no está disponible para este plugin.",
  ],
  Código: ["Code", "Código"],
  Coleção: ["Collection", "Colección"],
  "Coleções estruturadas usadas pelos blocos Escolher": [
    "Structured collections used by Choose blocks",
    "Colecciones estructuradas usadas por los bloques Elegir",
  ],
  Compartilhar: ["Share", "Compartir"],
  "Conectar canal": ["Connect channel", "Conectar canal"],
  "Conectar e buscar modelos": ["Connect and load models", "Conectar y cargar modelos"],
  Concluído: ["Completed", "Completado"],
  Configuração: ["Settings", "Configuración"],
  Configurando: ["Configuring", "Configurando"],
  "Conexão OpenAI": ["OpenAI connection", "Conexión con OpenAI"],
  "Criar coleção": ["Create collection", "Crear colección"],
  "Criar ou consultar chave da API": ["Create or view API key", "Crear o consultar clave de API"],
  Criar: ["Create", "Crear"],
  "Revise os campos inválidos antes de aplicar.": [
    "Review the invalid fields before applying.",
    "Revisa los campos no válidos antes de aplicar.",
  ],
  "Dados de entrada": ["Input data", "Datos de entrada"],
  "Dados de saída": ["Output data", "Datos de salida"],
  "Dados locais deste dispositivo": [
    "Local data on this device",
    "Datos locales de este dispositivo",
  ],
  "Defina como cada processo funciona neste canal": [
    "Define how each process works in this channel",
    "Define cómo funciona cada proceso en este canal",
  ],
  "Descrição (opcional)": ["Description (optional)", "Descripción (opcional)"],
  Desconectar: ["Disconnect", "Desconectar"],
  Diário: ["Daily", "Diario"],
  "Duplicar configurações": ["Duplicate settings", "Duplicar configuración"],
  "Editar canal": ["Edit channel", "Editar canal"],
  "Editar coleção": ["Edit collection", "Editar colección"],
  Edição: ["Editing", "Edición"],
  "Em processamento": ["Processing", "Procesando"],
  English: ["English", "English"],
  "Entrega desta ação": ["Action output", "Entrega de esta acción"],
  Erro: ["Error", "Error"],
  "Escolha humana": ["Human choice", "Elección humana"],
  "Escolha um canal para abrir sua produção": [
    "Choose a channel to open its production workspace",
    "Elige un canal para abrir su espacio de producción",
  ],
  "Escolher opção": ["Choose an option", "Elegir una opción"],
  Escolher: ["Choose", "Elegir"],
  Escuro: ["Dark", "Oscuro"],
  "Estas preferências são globais e ficam salvas neste dispositivo.": [
    "These preferences are global and saved on this device.",
    "Estas preferencias son globales y se guardan en este dispositivo.",
  ],
  "Exibir alertas na central de notificações do Windows.": [
    "Show alerts in the Windows notification center.",
    "Mostrar alertas en el centro de notificaciones de Windows.",
  ],
  "Esta ação não exige campos adicionais.": [
    "This action does not require additional fields.",
    "Esta acción no requiere campos adicionales.",
  ],
  "Esta coleção ainda não possui itens.": [
    "This collection does not have any items yet.",
    "Esta colección todavía no tiene elementos.",
  ],
  "Executar processo": ["Run process", "Ejecutar proceso"],
  "Os blocos serão executados na ordem abaixo. A execução pausará sempre que o operador for humano.":
    [
      "The blocks will run in the order below. Execution will pause whenever the operator is human.",
      "Los bloques se ejecutarán en el orden indicado. La ejecución se pausará cuando el operador sea humano.",
    ],
  "Sem instruções adicionais": ["No additional instructions", "Sin instrucciones adicionales"],
  "Define o tema do vídeo a partir do método salvo.": [
    "Defines the video topic from the saved method.",
    "Define el tema del video a partir del método guardado.",
  ],
  "Cria títulos conforme o método salvo do canal.": [
    "Creates titles using the channel's saved method.",
    "Crea títulos según el método guardado del canal.",
  ],
  "Organiza a criação da thumbnail conforme o método salvo.": [
    "Organizes thumbnail creation using the saved method.",
    "Organiza la creación de la miniatura según el método guardado.",
  ],
  "Organiza a produção do roteiro conforme o método salvo.": [
    "Organizes script production using the saved method.",
    "Organiza la producción del guion según el método guardado.",
  ],
  "Organiza narração e áudio conforme o método salvo.": [
    "Organizes narration and audio using the saved method.",
    "Organiza la narración y el audio según el método guardado.",
  ],
  "Organiza os assets visuais conforme o método salvo.": [
    "Organizes visual assets using the saved method.",
    "Organiza los recursos visuales según el método guardado.",
  ],
  "Organiza a edição conforme o método salvo.": [
    "Organizes editing using the saved method.",
    "Organiza la edición según el método guardado.",
  ],
  "Organiza a publicação conforme o método salvo.": [
    "Organizes publishing using the saved method.",
    "Organiza la publicación según el método guardado.",
  ],
  Ações: ["Actions", "Acciones"],
  Etapa: ["Stage", "Etapa"],
  Prazo: ["Deadline", "Fecha límite"],
  Responsável: ["Owner", "Responsable"],
  Imagem: ["Image", "Imagen"],
  Link: ["Link", "Enlace"],
  Arquivo: ["File", "Archivo"],
  "Vários arquivos": ["Multiple files", "Varios archivos"],
  "Data e hora": ["Date and time", "Fecha y hora"],
  Decisão: ["Decision", "Decisión"],
  Seleção: ["Selection", "Selección"],
  "Seleção múltipla": ["Multiple selection", "Selección múltiple"],
  Modo: ["Mode", "Modo"],
  Origem: ["Source", "Origen"],
  Valor: ["Value", "Valor"],
  "Valor fixo": ["Fixed value", "Valor fijo"],
  "Layout de thumbnail": ["Thumbnail layout", "Diseño de miniatura"],
  "Prazo (opcional)": ["Deadline (optional)", "Fecha límite (opcional)"],
  "Adicionar caixa": ["Add box", "Añadir cuadro"],
  "Adicionar registro": ["Add record", "Añadir registro"],
  "Aguardando a etapa anterior": ["Waiting for the previous stage", "Esperando la etapa anterior"],
  "Aguardando ação humana": ["Waiting for human action", "Esperando una acción humana"],
  "Aguardando operador humano": ["Waiting for a human operator", "Esperando a un operador humano"],
  "Em execução": ["Running", "En ejecución"],
  "Preparando execução": ["Preparing execution", "Preparando la ejecución"],
  "Alterações pendentes": ["Pending changes", "Cambios pendientes"],
  "Erro ao salvar": ["Save error", "Error al guardar"],
  "Salvamento automático": ["Autosave", "Guardado automático"],
  "Adicionar a primeira ação": ["Add the first action", "Añadir la primera acción"],
  "Adicione a primeira ação. Um método pode ser simples ou combinar quantos blocos forem necessários.":
    [
      "Add the first action. A method can be simple or combine as many blocks as needed.",
      "Añade la primera acción. Un método puede ser simple o combinar tantos bloques como sea necesario.",
    ],
  "Adicione ao menos uma saída para concluir esta ação.": [
    "Add at least one output to complete this action.",
    "Añade al menos una salida para completar esta acción.",
  ],
  "Adicione caixas para montar a composição.": [
    "Add boxes to build the composition.",
    "Añade cuadros para crear la composición.",
  ],
  "Adicione quantos campos forem necessários para representar cada opção.": [
    "Add as many fields as needed to represent each option.",
    "Añade tantos campos como sean necesarios para representar cada opción.",
  ],
  "Adicione seu primeiro canal para começar a organizar a produção de conteúdo.": [
    "Add your first channel to start organizing content production.",
    "Añade tu primer canal para empezar a organizar la producción de contenido.",
  ],
  "Ao atingir o limite, a validação permanece pausada para decisão humana.": [
    "When the limit is reached, validation remains paused for a human decision.",
    "Al alcanzar el límite, la validación permanece pausada para una decisión humana.",
  ],
  "As posições e dimensões são salvas em porcentagens para funcionar em qualquer resolução 16:9.": [
    "Positions and dimensions are saved as percentages to work at any 16:9 resolution.",
    "Las posiciones y dimensiones se guardan como porcentajes para funcionar en cualquier resolución 16:9.",
  ],
  "As tarefas aparecerão aqui quando um processo chegar a um bloco Humano.": [
    "Tasks will appear here when a process reaches a Human block.",
    "Las tareas aparecerán aquí cuando un proceso llegue a un bloque Humano.",
  ],
  "Atualize o nome e os campos usados pelos itens desta coleção.": [
    "Update the name and fields used by items in this collection.",
    "Actualiza el nombre y los campos usados por los elementos de esta colección.",
  ],
  "Biblioteca de métodos de": ["Method library for", "Biblioteca de métodos de"],
  "Biblioteca Estratégica": ["Strategic Library", "Biblioteca Estratégica"],
  "Biblioteca global de métodos de criação salvos nos canais.": [
    "Global library of creation methods saved across channels.",
    "Biblioteca global de métodos de creación guardados en los canales.",
  ],
  "Bloco anterior": ["Previous block", "Bloque anterior"],
  "Processo anterior": ["Previous process", "Proceso anterior"],
  "Dados do projeto": ["Project data", "Datos del proyecto"],
  "Campos de cada registro": ["Fields for each record", "Campos de cada registro"],
  "Coleção estratégica": ["Strategic collection", "Colección estratégica"],
  "Aplicar importação": ["Apply import", "Aplicar importación"],
  "Base reutilizada no Canal": ["Base reused in the Channel", "Base reutilizada en el Canal"],
  "Revise a estrutura e a prontidão local antes de aplicar o Método neste Canal.": [
    "Review the structure and local readiness before applying the Method to this Channel.",
    "Revisa la estructura y la preparación local antes de aplicar el Método en este Canal.",
  ],
  "Coletar informações ou mídias externas.": [
    "Collect external information or media.",
    "Recopilar información o medios externos.",
  ],
  "Selecionar itens preexistentes da Biblioteca Estratégica.": [
    "Select existing items from the Strategic Library.",
    "Seleccionar elementos existentes de la Biblioteca Estratégica.",
  ],
  "Gerar conteúdo, arquivos ou executar código.": [
    "Generate content, files, or run code.",
    "Generar contenido, archivos o ejecutar código.",
  ],
  "Testar qualidade, regras ou pedir aprovação.": [
    "Test quality, rules, or request approval.",
    "Comprobar calidad, reglas o solicitar aprobación.",
  ],
  "Configurar método": ["Configure method", "Configurar método"],
  "Criar ou importar método": ["Create or import method", "Crear o importar método"],
  "Crie métodos dentro de um canal ou importe um arquivo compartilhado.": [
    "Create methods within a channel or import a shared file.",
    "Crea métodos dentro de un canal o importa un archivo compartido.",
  ],
  "Crie uma coleção, defina os campos que formam cada item e depois alimente essa base.": [
    "Create a collection, define the fields that make up each item, then populate it.",
    "Crea una colección, define los campos de cada elemento y después completa esa base.",
  ],
  "Dê um nome à coleção e defina o formato que todos os seus itens seguirão.": [
    "Name the collection and define the format all its items will follow.",
    "Asigna un nombre a la colección y define el formato que seguirán todos sus elementos.",
  ],
  "Defina os campos internos desta lista no editor do método.": [
    "Define this list's internal fields in the method editor.",
    "Define los campos internos de esta lista en el editor del método.",
  ],
  "Definir primeiro campo": ["Define first field", "Definir el primer campo"],
  "Digite o nome do canal abaixo para confirmar:": [
    "Enter the channel name below to confirm:",
    "Introduce el nombre del canal para confirmar:",
  ],
  "Escolha um canal para abrir sua produção.": [
    "Choose a channel to open its production workspace.",
    "Elige un canal para abrir su espacio de producción.",
  ],
  "Escolha uma base salva em outro canal. Uma cópia será criada neste canal para você reconfigurar livremente.":
    [
      "Choose a base saved in another channel. A copy will be created in this channel for you to configure freely.",
      "Elige una base guardada en otro canal. Se creará una copia en este canal para que la configures libremente.",
    ],
  "Escolher uma opção": ["Choose one option", "Elegir una opción"],
  "Escolher várias opções": ["Choose multiple options", "Elegir varias opciones"],
  "Esta ação excluirá permanentemente o canal, seus projetos, métodos e itens da biblioteca.": [
    "This action will permanently delete the channel, its projects, methods, and library items.",
    "Esta acción eliminará permanentemente el canal, sus proyectos, métodos y elementos de la biblioteca.",
  ],
  "Este método está vazio": ["This method is empty", "Este método está vacío"],
  "Explique o que deve ser feito e qual resultado é esperado.": [
    "Explain what should be done and what result is expected.",
    "Explica qué debe hacerse y qué resultado se espera.",
  ],
  "Máximo de tentativas": ["Maximum attempts", "Máximo de intentos"],
  "Nome da entrada": ["Input name", "Nombre de la entrada"],
  "Nome do projeto": ["Project name", "Nombre del proyecto"],
  "Nova entrada": ["New input", "Nueva entrada"],
  "Nova entrega": ["New output", "Nueva entrega"],
  "Novo campo": ["New field", "Nuevo campo"],
  "Relacione esta validação a uma ação anterior e defina o que acontece com o resultado.": [
    "Link this validation to a previous action and define what happens to the result.",
    "Vincula esta validación a una acción anterior y define qué ocurre con el resultado.",
  ],
  "Selecione uma ação anterior": ["Select a previous action", "Selecciona una acción anterior"],
  "Saída apresentada para escolha": [
    "Output offered for selection",
    "Salida presentada para elegir",
  ],
  "Saída enviada ao plugin": ["Output sent to the plugin", "Salida enviada al plugin"],
  "Aprovar o bloco inteiro": ["Approve the whole block", "Aprobar el bloque completo"],
  "Selecione a saída com as opções": [
    "Select the output containing the options",
    "Selecciona la salida con las opciones",
  ],
  "O bloco selecionado precisa declarar uma saída para oferecer opções.": [
    "The selected block must declare an output to offer options.",
    "El bloque seleccionado debe declarar una salida para ofrecer opciones.",
  ],
  "Refazer o bloco validado": ["Redo the validated block", "Rehacer el bloque validado"],
  "Pausar para revisão manual": ["Pause for manual review", "Pausar para revisión manual"],
  "Resultado do processo": ["Process result", "Resultado del proceso"],
  "Saída do bloco": ["Block output", "Salida del bloque"],
  "Saída compatível": ["Compatible output", "Salida compatible"],
  "Compatível mais recente": ["Latest compatible", "Compatible más reciente"],
  "Valor usado nesta entrada": ["Value used for this input", "Valor usado en esta entrada"],
  "Opções fixas, uma por linha (opcional)": [
    "Fixed options, one per line (optional)",
    "Opciones fijas, una por línea (opcional)",
  ],
  "Uma opção por linha": ["One option per line", "Una opción por línea"],
  "Selecione um bloco para configurar a ação.": [
    "Select a block to configure the action.",
    "Selecciona un bloque para configurar la acción.",
  ],
  "Selecione a coleção deste bloco": [
    "Select this block's collection",
    "Selecciona la colección de este bloque",
  ],
  "Selecione o resultado": ["Select the result", "Selecciona el resultado"],
  "Escolha um dos itens da coleção para continuar o método.": [
    "Choose one of the collection items to continue the method.",
    "Elige uno de los elementos de la colección para continuar el método.",
  ],
  "Volte ao método e selecione qual coleção pertence a este bloco Escolher.": [
    "Return to the method and select the collection for this Choose block.",
    "Vuelve al método y selecciona la colección de este bloque Elegir.",
  ],
  "Abrir Biblioteca Estratégica": ["Open Strategic Library", "Abrir Biblioteca Estratégica"],
  "Execução do método": ["Method execution", "Ejecución del método"],
  "Resultados produzidos": ["Produced results", "Resultados producidos"],
  "Esta ação foi concluída sem uma entrega visual.": [
    "This action was completed without a visual output.",
    "Esta acción se completó sin una entrega visual.",
  ],
  "Executando esta ação conforme a posição definida no método.": [
    "Running this action in the position defined by the method.",
    "Ejecutando esta acción según la posición definida en el método.",
  ],
  "Entregue o resultado final deste processo": [
    "Deliver the final result for this process",
    "Entrega el resultado final de este proceso",
  ],
  "Os blocos do método terminaram. Este resultado será salvo no projeto e poderá alimentar os próximos processos.":
    [
      "The method blocks are complete. This result will be saved to the project and can feed subsequent processes.",
      "Los bloques del método han terminado. Este resultado se guardará en el proyecto y podrá alimentar los procesos siguientes.",
    ],
  "Resultado universal": ["Universal result", "Resultado universal"],
  "Salvar resultado e concluir": ["Save result and complete", "Guardar resultado y finalizar"],
  "Realize esta ação e registre as entregas para continuar.": [
    "Complete this action and record its outputs to continue.",
    "Realiza esta acción y registra sus entregas para continuar.",
  ],
  "Execução automática": ["Automatic execution", "Ejecución automática"],
  "Este bloco será executado pelo plugin configurado no Método.": [
    "This block will be run by the plugin configured in the Method.",
    "Este bloque será ejecutado por el plugin configurado en el Método.",
  ],
  "Fornecido na execução": ["Provided at runtime", "Proporcionado durante la ejecución"],
  "Fornecer na execução": ["Provide at runtime", "Proporcionar durante la ejecución"],
  Obrigatória: ["Required", "Obligatoria"],
  "Arquivos e dados desta execução": [
    "Files and data for this run",
    "Archivos y datos de esta ejecución",
  ],
  "O ContentFlow salva estes itens na execução e entrega ao plugin somente pelas portas declaradas.":
    [
      "ContentFlow stores these items in the run and sends them to the plugin only through its declared ports.",
      "ContentFlow guarda estos elementos en la ejecución y los entrega al plugin solo mediante los puertos declarados.",
    ],
  "Enviar e executar": ["Send and run", "Enviar y ejecutar"],
  "Entradas enviadas. O plugin será iniciado.": [
    "Inputs sent. The plugin will start.",
    "Entradas enviadas. El plugin se iniciará.",
  ],
  "Não foi possível enviar as entradas": [
    "Could not send the inputs",
    "No se pudieron enviar las entradas",
  ],
  "Formato de arquivo incompatível": [
    "Incompatible file format",
    "Formato de archivo incompatible",
  ],
  "não atende às restrições MIME deste campo.": [
    "does not meet this field's MIME restrictions.",
    "no cumple las restricciones MIME de este campo.",
  ],
  "Não foi possível salvar o arquivo": ["Could not save the file", "No se pudo guardar el archivo"],
  "Salvando...": ["Saving...", "Guardando..."],
  "Executando automaticamente...": ["Running automatically...", "Ejecutando automáticamente..."],
  "Cancelar execução": ["Cancel execution", "Cancelar ejecución"],
  "Existem entradas sem conexão": ["Some inputs are not connected", "Hay entradas sin conexión"],
  "Não informado": ["Not provided", "No informado"],
  "Nenhum registro": ["No records", "Ningún registro"],
  "Nenhuma opção disponível.": ["No options available.", "No hay opciones disponibles."],
  "Opção salva indisponível": ["Saved option unavailable", "Opción guardada no disponible"],
  "Atualizar opções": ["Refresh options", "Actualizar opciones"],
  "Carregando opções…": ["Loading options…", "Cargando opciones…"],
  "Não foi possível carregar as opções.": [
    "Could not load the options.",
    "No se pudieron cargar las opciones.",
  ],
  "Selecionar arquivo": ["Select file", "Seleccionar archivo"],
  "Selecionar arquivos": ["Select files", "Seleccionar archivos"],
  "Selecione uma decisão": ["Select a decision", "Selecciona una decisión"],
  "Selecione uma opção": ["Select an option", "Selecciona una opción"],
  Aprovar: ["Approve", "Aprobar"],
  Reprovar: ["Reject", "Rechazar"],
  "Ação humana necessária": ["Human action required", "Se requiere una acción humana"],
  "Ações humanas e erros de execução aparecerão aqui quando precisarem de atenção.": [
    "Human actions and execution errors will appear here when they need attention.",
    "Las acciones humanas y los errores de ejecución aparecerán aquí cuando requieran atención.",
  ],
  "Ações humanas e falhas permanecem aqui até serem resolvidas.": [
    "Human actions and failures remain here until they are resolved.",
    "Las acciones humanas y los fallos permanecen aquí hasta que se resuelvan.",
  ],
  "Concluir ação humana": ["Complete human action", "Completar acción humana"],
  "Sua biblioteca está vazia": ["Your library is empty", "Tu biblioteca está vacía"],
  "Use “Adicionar item” para preencher os campos definidos na coleção.": [
    "Use “Add item” to fill in the fields defined in the collection.",
    "Usa “Añadir elemento” para completar los campos definidos en la colección.",
  ],
  "Excluir item": ["Delete item", "Eliminar elemento"],
  "Excluir projeto": ["Delete project", "Eliminar proyecto"],
  "Substituir imagem": ["Replace image", "Sustituir imagen"],
  "Mostrar informações do canal": ["Show channel information", "Mostrar información del canal"],
  "Quadro da thumbnail (16:9)": ["Thumbnail canvas (16:9)", "Lienzo de miniatura (16:9)"],
  "Mover para frente": ["Bring forward", "Traer al frente"],
  "Mover para trás": ["Send backward", "Enviar atrás"],
  "Layout vazio": ["Empty layout", "Diseño vacío"],
  "Método de": ["Method for", "Método de"],
  "Usar em outro canal": ["Use in another channel", "Usar en otro canal"],
  "Nenhum plugin instalado é compatível com este bloco, processo e contrato de saída.": [
    "No installed plugin is compatible with this block, process, and output contract.",
    "Ningún plugin instalado es compatible con este bloque, proceso y contrato de salida.",
  ],
  "permissões declaradas": ["declared permissions", "permisos declarados"],
  "Executa qualquer bloco baseado em linguagem com um modelo de texto compatível com a Responses API da OpenAI.":
    [
      "Runs any language-based block with a text model compatible with the OpenAI Responses API.",
      "Ejecuta cualquier bloque basado en lenguaje con un modelo de texto compatible con la API Responses de OpenAI.",
    ],
  "Execução cancelada": ["Execution cancelled", "Ejecución cancelada"],
  "Perfil de navegador ocupado.": [
    "Browser profile is busy.",
    "El perfil del navegador está ocupado.",
  ],
  "O navegador não respondeu. A sessão foi preservada.": [
    "The browser did not respond. The session was preserved.",
    "El navegador no respondió. Se conservó la sesión.",
  ],
  "Exportar manifesto": ["Export manifest", "Exportar manifiesto"],
  "Frequência de publicação": ["Publishing frequency", "Frecuencia de publicación"],
  "Gerencie as ferramentas que executam blocos de IA e Código": [
    "Manage tools that run AI and Code blocks",
    "Gestiona las herramientas que ejecutan bloques de IA y Código",
  ],
  Humano: ["Human", "Humano"],
  IA: ["AI", "IA"],
  Idioma: ["Language", "Idioma"],
  Notificações: ["Notifications", "Notificaciones"],
  "Notificações do Windows": ["Windows notifications", "Notificaciones de Windows"],
  Preferências: ["Preferences", "Preferencias"],
  "Reproduzir um som quando uma nova pendência ou erro precisar de atenção.": [
    "Play a sound when a new task or error needs attention.",
    "Reproducir un sonido cuando una nueva tarea o error requiera atención.",
  ],
  "Som de alerta": ["Alert sound", "Sonido de alerta"],
  "Sempre ativo": ["Always on", "Siempre activo"],
  "Pendências e erros na barra de tarefas": [
    "Tasks and errors on the taskbar",
    "Tareas y errores en la barra de tareas",
  ],
  "Importar método": ["Import method", "Importar método"],
  Importar: ["Import", "Importar"],
  "Incluídos no aplicativo": ["Included with the app", "Incluidos en la aplicación"],
  Incluído: ["Included", "Incluido"],
  "Informe o resultado final": ["Enter the final result", "Introduce el resultado final"],
  Inglês: ["English", "Inglés"],
  "Instalação local e compartilhável": [
    "Local, shareable installation",
    "Instalación local y compartible",
  ],
  Instalado: ["Installed", "Instalado"],
  "Instalados pelo usuário": ["User-installed", "Instalados por el usuario"],
  "Instruções para o operador": ["Operator instructions", "Instrucciones para el operador"],
  "Lista de textos": ["Text list", "Lista de textos"],
  "Lista de registros": ["Record list", "Lista de registros"],
  "Método pronto para executar": ["Method ready to run", "Método listo para ejecutar"],
  "Métodos de Criação": ["Creation Methods", "Métodos de creación"],
  "Métodos salvos": ["Saved methods", "Métodos guardados"],
  Métodos: ["Methods", "Métodos"],
  "Manifestos que precisam de correção": [
    "Manifests that need attention",
    "Manifiestos que necesitan corrección",
  ],
  Miniatura: ["Thumbnail", "Miniatura"],
  "Mover para baixo": ["Move down", "Mover hacia abajo"],
  "Mover para cima": ["Move up", "Mover hacia arriba"],
  "Narração e Áudio": ["Narration and Audio", "Narración y audio"],
  Navegação: ["Navigation", "Navegación"],
  "Nenhum canal ainda": ["No channels yet", "Aún no hay canales"],
  "Nenhum método encontrado": ["No methods found", "No se encontraron métodos"],
  "Nenhum plugin instalado ainda": ["No plugins installed yet", "Aún no hay plugins instalados"],
  "Nenhum projeto ainda": ["No projects yet", "Aún no hay proyectos"],
  "Nenhuma ação humana aguardando": [
    "No human actions waiting",
    "No hay acciones humanas pendientes",
  ],
  "Nenhuma pendência ou erro": ["No tasks or errors", "No hay tareas ni errores"],
  "Nenhuma imagem selecionada": ["No image selected", "Ninguna imagen seleccionada"],
  "Nenhuma coleção vinculada": ["No collection linked", "No hay una colección vinculada"],
  "Nenhuma entrada específica. Os resultados anteriores continuam disponíveis como contexto durante a produção.":
    [
      "No specific input. Previous results remain available as context during production.",
      "No hay una entrada específica. Los resultados anteriores siguen disponibles como contexto durante la producción.",
    ],
  Nicho: ["Niche", "Nicho"],
  "Nome da coleção": ["Collection name", "Nombre de la colección"],
  "Nome da saída": ["Output name", "Nombre de la salida"],
  Nome: ["Name", "Nombre"],
  "Não iniciado": ["Not started", "No iniciado"],
  "Nova coleção estratégica": ["New strategic collection", "Nueva colección estratégica"],
  "Nova tentativa solicitada pela validação": [
    "New attempt requested by validation",
    "La validación solicitó un nuevo intento",
  ],
  "Novo canal": ["New channel", "Nuevo canal"],
  "Novo item": ["New item", "Nuevo elemento"],
  "Novo projeto": ["New project", "Nuevo proyecto"],
  "Criar projeto": ["Create project", "Crear proyecto"],
  "Nome*": ["Name*", "Nombre*"],
  Número: ["Number", "Número"],
  "O projeto inicia na primeira etapa configurada do Canal:": [
    "The project starts at the first stage configured for the Channel:",
    "El proyecto comienza en la primera etapa configurada del Canal:",
  ],
  Obrigatório: ["Required", "Obligatorio"],
  "Ocultar informações do canal": ["Hide channel information", "Ocultar información del canal"],
  "Operador responsável": ["Responsible operator", "Operador responsable"],
  "Página não encontrada": ["Page not found", "Página no encontrada"],
  "Pausar produção": ["Pause production", "Pausar producción"],
  "Pendências humanas": ["Human tasks", "Tareas humanas"],
  "Pendências e erros": ["Tasks and errors", "Tareas y errores"],
  "Erro no bloco": ["Block error", "Error en el bloque"],
  "Erros de execução": ["Execution errors", "Errores de ejecución"],
  "Validação pendente": ["Pending validation", "Validación pendiente"],
  "Plugin executor": ["Runner plugin", "Plugin ejecutor"],
  "Plugin necessário para continuar": [
    "Plugin required to continue",
    "Se necesita un plugin para continuar",
  ],
  "Plugins disponíveis": ["Available plugins", "Plugins disponibles"],
  Plugins: ["Plugins", "Plugins"],
  Português: ["Portuguese", "Portugués"],
  "Preencha o formato definido para esta coleção.": [
    "Fill in the format defined for this collection.",
    "Completa el formato definido para esta colección.",
  ],
  "Processos cobertos": ["Covered processes", "Procesos cubiertos"],
  "Processos do projeto": ["Project processes", "Procesos del proyecto"],
  "Processos universais": ["Universal processes", "Procesos universales"],
  "Método principal": ["Primary Method", "Método primario"],
  "Dependência incluída": ["Included dependency", "Dependencia incluida"],
  "Conjunto do Canal": ["Channel set", "Conjunto del Canal"],
  "Coleções incluídas como estrutura": [
    "Collections included as structure",
    "Colecciones incluidas como estructura",
  ],
  campos: ["fields", "campos de datos"],
  vínculos: ["bindings", "enlaces"],
  "Compartilhar itens": ["Share items", "Compartir elementos"],
  "Compartilhar Método": ["Share Method", "Compartir Método"],
  "Compartilhar pacote de Métodos": ["Share Methods package", "Compartir paquete de Métodos"],
  "Revise o conteúdo e a preparação antes de baixar o pacote.": [
    "Review the content and preparation before downloading the package.",
    "Revisa el contenido y la preparación antes de descargar el paquete.",
  ],
  "Métodos incluídos no pacote": [
    "Methods included in the package",
    "Métodos incluidos en el paquete",
  ],
  "Baixar pacote": ["Download package", "Descargar paquete"],
  "Itens incluídos no compartilhamento": [
    "Items included in sharing",
    "Elementos incluidos al compartir",
  ],
  "Este pacote declara itens incluídos.": [
    "This package declares included items.",
    "Este paquete declara elementos incluidos.",
  ],
  "Somente a estrutura das coleções está incluída.": [
    "Only the collection structure is included.",
    "Solo se incluye la estructura de las colecciones.",
  ],
  "Ordem resultante": ["Resulting order", "Orden resultante"],
  "As dependências selecionadas não formam uma ordem válida.": [
    "The selected dependencies do not form a valid order.",
    "Las dependencias seleccionadas no forman un orden válido.",
  ],
  "Fonte incluída na importação": [
    "Source included in the import",
    "Fuente incluida en la importación",
  ],
  "Fonte já disponível no Canal de destino": [
    "Source already available in the destination Channel",
    "Fuente ya disponible en el Canal de destino",
  ],
  "Fonte ainda não disponível no Canal de destino": [
    "Source not yet available in the destination Channel",
    "Fuente aún no disponible en el Canal de destino",
  ],
  "Abrir editor do Método para corrigir": [
    "Open the Method editor to fix it",
    "Abrir el editor del Método para corregirlo",
  ],
  "Plugin ausente": ["Plugin missing", "Falta el plugin"],
  "Capability ausente": ["Capability missing", "Falta la capability"],
  "Plugin desativado ou indisponível": [
    "Plugin disabled or unavailable",
    "Plugin desactivado o no disponible",
  ],
  "Conexão local pendente": ["Local connection pending", "Conexión local pendiente"],
  "Plugin pronto": ["Plugin ready", "Plugin listo"],
  "Abrir Plugins para corrigir": ["Open Plugins to fix it", "Abrir Plugins para corregirlo"],
  "Associe uma conexão local no editor do Método antes de executar.": [
    "Associate a local connection in the Method editor before running it.",
    "Asocia una conexión local en el editor del Método antes de ejecutarlo.",
  ],
  "O editor aceita somente um Método por vez.": [
    "The editor accepts only one Method at a time.",
    "El editor acepta solo un Método a la vez.",
  ],
  "O Método principal não foi identificado.": [
    "The primary Method could not be identified.",
    "No se pudo identificar el Método principal.",
  ],
  "Reordenar processo": ["Reorder process", "Reordenar proceso"],
  "Salvando ordem...": ["Saving order...", "Guardando el orden..."],
  "A nova ordem invalida uma dependência entre Métodos.": [
    "The new order breaks a dependency between Methods.",
    "El nuevo orden rompe una dependencia entre Métodos.",
  ],
  "Mova o processo que fornece a entrada para uma posição anterior ao processo que depende dele.": [
    "Move the process that provides the input before the process that depends on it.",
    "Mueve el proceso que proporciona la entrada antes del proceso que depende de ella.",
  ],
  "Não foi possível salvar a ordem dos processos. Recarregue e tente novamente.": [
    "Could not save the process order. Reload and try again.",
    "No se pudo guardar el orden de los procesos. Recarga e inténtalo de nuevo.",
  ],
  "O Método mudou em outra aba. Recarregue antes de salvar suas alterações.": [
    "The Method changed in another tab. Reload before saving your changes.",
    "El Método cambió en otra pestaña. Recarga antes de guardar tus cambios.",
  ],
  Processos: ["Processes", "Procesos"],
  "Configurar bloco de ação": ["Configure action block", "Configurar bloque de acción"],
  "Edite operador, instruções, entradas, saídas e execução deste bloco.": [
    "Edit this block's operator, instructions, inputs, outputs, and execution.",
    "Edita el operador, las instrucciones, las entradas, las salidas y la ejecución de este bloque.",
  ],
  "Clique, segure e arraste para reordenar": [
    "Click, hold, and drag to reorder",
    "Haz clic, mantén pulsado y arrastra para reordenar",
  ],
  "Recolher processos universais": [
    "Collapse universal processes",
    "Contraer procesos universales",
  ],
  "Expandir processos universais": ["Expand universal processes", "Expandir procesos universales"],
  saída: ["output", "salida"],
  saídas: ["outputs", "salidas"],
  "Procurando plugins locais...": ["Looking for local plugins...", "Buscando plugins locales..."],
  "Projeto não encontrado": ["Project not found", "Proyecto no encontrado"],
  Projeto: ["Project", "Proyecto"],
  Projetos: ["Projects", "Proyectos"],
  Publicação: ["Publishing", "Publicación"],
  Quinzenal: ["Every two weeks", "Quincenal"],
  "Quer participar do desenvolvimento do ContentFlow?": [
    "Want to help develop ContentFlow?",
    "¿Quieres participar en el desarrollo de ContentFlow?",
  ],
  "Saiba mais sobre o projeto ContentFlow": [
    "Learn more about the ContentFlow project",
    "Conoce más sobre el proyecto ContentFlow",
  ],
  "Regra de validação": ["Validation rule", "Regla de validación"],
  "Remover bloco": ["Remove block", "Eliminar bloque"],
  "Remover canal": ["Remove channel", "Eliminar canal"],
  "Remover canal?": ["Remove channel?", "¿Eliminar canal?"],
  "Remover campo": ["Remove field", "Eliminar campo"],
  Remover: ["Remove", "Eliminar"],
  "Resultado final": ["Final result", "Resultado final"],
  Roteiro: ["Script", "Guion"],
  "Salvar agora": ["Save now", "Guardar ahora"],
  "Salvar alterações": ["Save changes", "Guardar cambios"],
  "Editar entrega": ["Edit output", "Editar salida"],
  "Entrega atualizada": ["Output updated", "Salida actualizada"],
  Falhou: ["Failed", "Falló"],
  "Não foi possível salvar a edição": [
    "Could not save the changes",
    "No se pudieron guardar los cambios",
  ],
  "Salvo automaticamente": ["Saved automatically", "Guardado automáticamente"],
  "Selecionar imagem": ["Select image", "Seleccionar imagen"],
  "Selecione o canal": ["Select a channel", "Selecciona un canal"],
  "Selecione um plugin compatível": [
    "Select a compatible plugin",
    "Selecciona un plugin compatible",
  ],
  "Sem instruções": ["No instructions", "Sin instrucciones"],
  "Seus canais": ["Your channels", "Tus canales"],
  "Sim ou não": ["Yes or no", "Sí o no"],
  "Sobre o que é esse canal, público-alvo, tom de voz…": [
    "What this channel is about, audience, tone of voice…",
    "De qué trata este canal, audiencia, tono de voz…",
  ],
  "Solte para posicionar": ["Drop to position", "Suelta para posicionar"],
  Tabela: ["Table", "Tabla"],
  Tema: ["Topic", "Tema"],
  "Texto curto": ["Short text", "Texto corto"],
  "Texto longo": ["Long text", "Texto largo"],
  Thumbnail: ["Thumbnail", "Miniatura"],
  "Título *": ["Title *", "Título *"],
  Título: ["Title", "Título"],
  "Tarefas humanas": ["Human tasks", "Tareas humanas"],
  "Todos os processos": ["All processes", "Todos los procesos"],
  "Use da biblioteca": ["Use from library", "Usar de la biblioteca"],
  "Use nosso agente para auxiliar na criação do seu método": [
    "Use our agent to help create your method",
    "Usa nuestro agente para ayudarte a crear tu método",
  ],
  "Use, compartilhe e gerencie métodos salvos nos seus canais": [
    "Use, share, and manage methods saved in your channels",
    "Usa, comparte y gestiona los métodos guardados en tus canales",
  ],
  Validar: ["Validate", "Validar"],
  "Ver estrutura e código": ["View structure and code", "Ver estructura y código"],
  "Visão geral": ["Overview", "Vista general"],
  "Workspaces independentes de estratégia e produção": [
    "Independent strategy and production workspaces",
    "Espacios independientes de estrategia y producción",
  ],
  "Página inicial": ["Home", "Inicio"],
  Espanhol: ["Spanish", "Español"],
  "Claro e escuro": ["Light and dark", "Claro y oscuro"],
  "Use, compartilhe e gerencie Métodos salvos nos seus canais": [
    "Use, share, and manage Methods saved in your channels",
    "Usa, comparte y gestiona los Métodos guardados en tus canales",
  ],
  "Buscar por nome, Canal, processo ou ação...": [
    "Search by name, Channel, process, or action...",
    "Buscar por nombre, Canal, proceso o acción...",
  ],
  "Recursos para criar Métodos": ["Resources for creating Methods", "Recursos para crear Métodos"],
  "Use um agente conectado ao ContentFlow, o agente guiado ou a skill atualizada.": [
    "Use an agent connected to ContentFlow, the guided agent, or the updated skill.",
    "Usa un agente conectado a ContentFlow, el agente guiado o la skill actualizada.",
  ],
  "Conectar agente via MCP": ["Connect agent via MCP", "Conectar agente mediante MCP"],
  "Configuração direta no canal": [
    "Direct channel configuration",
    "Configuración directa en el canal",
  ],
  "Conectar um agente ao ContentFlow": [
    "Connect an agent to ContentFlow",
    "Conectar un agente a ContentFlow",
  ],
  "Use esta configuração em qualquer agente compatível com MCP. O ContentFlow precisa permanecer aberto durante a criação e os testes dos Métodos.":
    [
      "Use this configuration with any MCP-compatible agent. ContentFlow must remain open while Methods are created and tested.",
      "Usa esta configuración con cualquier agente compatible con MCP. ContentFlow debe permanecer abierto durante la creación y las pruebas de los Métodos.",
    ],
  "Abra as configurações MCP do seu agente.": [
    "Open your agent's MCP settings.",
    "Abre la configuración MCP de tu agente.",
  ],
  "Cole a configuração abaixo e inicie a conexão.": [
    "Paste the configuration below and start the connection.",
    "Pega la configuración de abajo e inicia la conexión.",
  ],
  "Descreva como você produz e peça para o agente validar antes de aplicar.": [
    "Describe how you produce content and ask the agent to validate before applying.",
    "Describe cómo produces contenido y pide al agente que valide antes de aplicar.",
  ],
  "O agente pode ler este canal, os Métodos e as capacidades dos plugins instalados. Ele pode associar conexões locais existentes, mas não cria canais nem plugins e nunca recebe senhas, tokens ou outros segredos.":
    [
      "The agent can read this channel, its Methods, and installed plugin capabilities. It can associate existing local connections, but it cannot create channels or plugins and never receives passwords, tokens, or other secrets.",
      "El agente puede leer este canal, sus Métodos y las capacidades de los plugins instalados. Puede asociar conexiones locales existentes, pero no crea canales ni plugins y nunca recibe contraseñas, tokens ni otros secretos.",
    ],
  "Preparando configuração MCP...": [
    "Preparing MCP configuration...",
    "Preparando la configuración MCP...",
  ],
  "Não foi possível preparar a conexão MCP.": [
    "The MCP connection could not be prepared.",
    "No se pudo preparar la conexión MCP.",
  ],
  "Configuração do servidor MCP local": [
    "Local MCP server configuration",
    "Configuración del servidor MCP local",
  ],
  "Copiar configuração": ["Copy configuration", "Copiar configuración"],
  Copiado: ["Copied", "Copiado"],
  "Configuração MCP copiada": ["MCP configuration copied", "Configuración MCP copiada"],
  "Alguns agentes pedem os campos command e args separadamente; os mesmos valores aparecem nesta configuração.":
    [
      "Some agents request the command and args fields separately; the same values appear in this configuration.",
      "Algunos agentes solicitan los campos command y args por separado; los mismos valores aparecen en esta configuración.",
    ],
  "Use o agente guiado ou baixe a skill atualizada para trabalhar com seu agente de IA.": [
    "Use the guided agent or download the updated skill to work with your AI agent.",
    "Usa el agente guiado o descarga la skill actualizada para trabajar con tu agente de IA.",
  ],
  "Baixar skill de Métodos": ["Download Methods skill", "Descargar skill de Métodos"],
  "Contrato e referências atualizados": [
    "Updated contract and references",
    "Contrato y referencias actualizados",
  ],
  "Canais com Métodos": ["Channels with Methods", "Canales con Métodos"],
  "Alterar capa": ["Change cover", "Cambiar portada"],
  Reutilizar: ["Reuse", "Reutilizar"],
  "Instalar plugin": ["Install plugin", "Instalar plugin"],
  "Verificar atualizações": ["Check for updates", "Buscar actualizaciones"],
  "Componentes externos": ["External components", "Componentes externos"],
  "O ContentFlow é instalado sem plugins. Baixe o pacote, extraia uma vez e instale todos de uma vez pela pasta raiz — ou informe a pasta de apenas um plugin.":
    [
      "ContentFlow is installed without plugins. Download the package, extract it once, and install all plugins from the root folder—or select a single plugin folder.",
      "ContentFlow se instala sin plugins. Descarga el paquete, extráelo una vez e instala todos desde la carpeta raíz, o selecciona la carpeta de un solo plugin.",
    ],
  "Baixar plugins": ["Download plugins", "Descargar plugins"],
  "Mesmo fluxo para qualquer autor": [
    "Same flow for every author",
    "El mismo flujo para cualquier autor",
  ],
  "Baixar Browser Bridge": ["Download Browser Bridge", "Descargar Browser Bridge"],
  "Somente para automação web": ["For web automation only", "Solo para automatización web"],
  "Baixar skill de plugins": ["Download plugin skill", "Descargar skill de plugins"],
  "Para criar com um agente de IA": [
    "For building with an AI agent",
    "Para crear con un agente de IA",
  ],
  "Todas as capacidades": ["All capabilities", "Todas las capacidades"],
  "Todos os blocos": ["All blocks", "Todos los bloques"],
  Capacidade: ["Capability", "Capacidad"],
  Processo: ["Process", "Proceso"],
  "Pesquisar plugins por nome...": ["Search plugins by name...", "Buscar plugins por nombre..."],
  "Nenhum plugin corresponde aos filtros": [
    "No plugin matches the filters",
    "Ningún plugin coincide con los filtros",
  ],
  "Ajuste a pesquisa ou limpe os filtros para voltar a visualizar o catálogo.": [
    "Adjust the search or clear the filters to view the catalog again.",
    "Ajusta la búsqueda o borra los filtros para volver a ver el catálogo.",
  ],
  "Atualizar informações": ["Refresh information", "Actualizar información"],
  "Executar novamente": ["Run again", "Ejecutar de nuevo"],
  Cancelado: ["Cancelled", "Cancelado"],
  "Use “Executar novamente” para iniciar uma nova execução deste processo.": [
    "Use “Run again” to start a new execution of this process.",
    "Usa “Ejecutar de nuevo” para iniciar una nueva ejecución de este proceso.",
  ],
  "O processo ainda não possui um método.": [
    "This process does not have a method yet.",
    "Este proceso aún no tiene un método.",
  ],
  "Histórico de escolhas": ["Choice history", "Historial de elecciones"],
  "Histórico de criações": ["Creation history", "Historial de creaciones"],
  "Extensão persistente do navegador": [
    "Persistent browser extension",
    "Extensión persistente del navegador",
  ],
  "Ao preparar uma conta, carregue esta pasta uma única vez em chrome://extensions. Ela fica fora da pasta do código e não muda quando o aplicativo é atualizado ou renomeado.":
    [
      "When preparing an account, load this folder once in chrome://extensions. It stays outside the code folder and does not change when the app is updated or renamed.",
      "Al preparar una cuenta, carga esta carpeta una sola vez en chrome://extensions. Permanece fuera de la carpeta del código y no cambia cuando la aplicación se actualiza o se renombra.",
    ],
  "Copiar caminho da extensão": ["Copy extension path", "Copiar ruta de la extensión"],
  "Caminho da extensão copiado": ["Extension path copied", "Ruta de la extensión copiada"],
  Preparar: ["Prepare", "Preparar"],
  Preparando: ["Preparing", "Preparando"],
  Pronto: ["Ready", "Listo"],
  "Prepare a conta na janela do navegador": [
    "Prepare the account in the browser window",
    "Prepara la cuenta en la ventana del navegador",
  ],
  "A janela continuará aberta. Instale ou atualize a extensão, faça login e feche o navegador quando terminar.":
    [
      "The window will remain open. Install or update the extension, sign in, and close the browser when you are finished.",
      "La ventana permanecerá abierta. Instala o actualiza la extensión, inicia sesión y cierra el navegador cuando termines.",
    ],
  "O perfil está pronto. Feche o navegador quando terminar a configuração.": [
    "The profile is ready. Close the browser when you finish configuring it.",
    "El perfil está listo. Cierra el navegador cuando termines de configurarlo.",
  ],
  "A janela permanecerá aberta para você corrigir a extensão ou o login. Feche o navegador quando terminar.":
    [
      "The window will remain open so you can fix the extension or sign-in. Close the browser when you are finished.",
      "La ventana permanecerá abierta para que puedas corregir la extensión o el inicio de sesión. Cierra el navegador cuando termines.",
    ],
  "Agora prepare a conta para confirmar a sessão neste perfil.": [
    "Now prepare the account to confirm the session in this profile.",
    "Ahora prepara la cuenta para confirmar la sesión en este perfil.",
  ],
  "Perfil adicionado": ["Profile added", "Perfil añadido"],
  "Perfil pronto": ["Profile ready", "Perfil listo"],
  "Perfil renomeado": ["Profile renamed", "Perfil renombrado"],
  "Perfil removido do gerenciamento": [
    "Profile removed from management",
    "Perfil eliminado de la gestión",
  ],
  "Este perfil ainda está vinculado a processos. Ao removê-lo deste plugin, será necessário configurar outro perfil nesses processos antes de executar. O perfil global e a sessão local serão preservados.":
    [
      "This profile is still linked to processes. After removing it from this plugin, you will need to configure another profile in those processes before running them. The global profile and local session will be preserved.",
      "Este perfil todavía está vinculado a procesos. Después de eliminarlo de este plugin, tendrás que configurar otro perfil en esos procesos antes de ejecutarlos. Se conservarán el perfil global y la sesión local.",
    ],
  "Remover este perfil deste plugin? O perfil global e a sessão local serão preservados.": [
    "Remove this profile from this plugin? The global profile and local session will be preserved.",
    "¿Eliminar este perfil de este plugin? Se conservarán el perfil global y la sesión local.",
  ],
  "Troque as referências antes de remover": [
    "Change the references before removing",
    "Cambia las referencias antes de eliminar",
  ],
  "Importar pacote de Métodos": ["Import Methods package", "Importar paquete de Métodos"],
  "Adicionar Método a um Canal": ["Add Method to a Channel", "Añadir Método a un Canal"],
  "Nome do novo Canal": ["New Channel name", "Nombre del nuevo Canal"],
  "Métodos que serão importados": ["Methods to be imported", "Métodos que se importarán"],
  "Nenhuma dependência externa foi encontrada.": [
    "No external dependency was found.",
    "No se encontró ninguna dependencia externa.",
  ],
  "Preparação necessária": ["Preparation required", "Preparación necesaria"],
  "Será importado junto.": [
    "It will be imported with the package.",
    "Se importará con el paquete.",
  ],
  "Já existe no Canal de destino.": [
    "It already exists in the target Channel.",
    "Ya existe en el Canal de destino.",
  ],
  "Crie ou importe esse Método antes de executar.": [
    "Create or import this Method before running.",
    "Crea o importa este Método antes de ejecutar.",
  ],
  "Uma conta ou conexão local deverá ser associada.": [
    "A local account or connection must be associated.",
    "Debe asociarse una cuenta o conexión local.",
  ],
  "Verifique se está instalado e ativo.": [
    "Check that it is installed and enabled.",
    "Comprueba que esté instalado y activo.",
  ],
  "Crie essa coleção e vincule-a ao bloco antes de executar.": [
    "Create this collection and link it to the block before running.",
    "Crea esta colección y vincúlala al bloque antes de ejecutar.",
  ],
  "O arquivo não informa os campos; consulte o autor do Método.": [
    "The file does not specify the fields; ask the Method author.",
    "El archivo no especifica los campos; consulta al autor del Método.",
  ],
  "Nenhum Método encontrado": ["No Method found", "No se encontró ningún Método"],
  "Crie Métodos dentro de um Canal ou importe um arquivo compartilhado.": [
    "Create Methods in a Channel or import a shared file.",
    "Crea Métodos en un Canal o importa un archivo compartido.",
  ],
  "processos configurados": ["processes configured", "procesos configurados"],
  entrega: ["output", "salida"],
  entregas: ["outputs", "salidas"],
  "Coleção:": ["Collection:", "Colección:"],
  "Entrega:": ["Output:", "Salida:"],
  "Usa:": ["Uses:", "Usa:"],
  "Revise o método de": ["Review the", "Revisa el método de"],
  "para liberar a execução.": ["method to enable execution.", "para habilitar la ejecución."],
  perfil: ["profile", "perfil"],
  perfis: ["profiles", "perfiles"],
  Fornecedor: ["Provider", "Proveedor"],
  "Instalado localmente": ["Installed locally", "Instalado localmente"],
  "Pasta de desenvolvimento": ["Development folder", "Carpeta de desarrollo"],
  "Entregas e capacidades": ["Outputs and capabilities", "Salidas y capacidades"],
  Texto: ["Text", "Texto"],
  Processamento: ["Processing", "Procesamiento"],
  "Permissões declaradas": ["Declared permissions", "Permisos declarados"],
  "Sem permissões adicionais.": ["No additional permissions.", "Sin permisos adicionales."],
  "Sem permissões adicionais": ["No additional permissions", "Sin permisos adicionales"],
  "Site do plugin": ["Plugin website", "Sitio del plugin"],
  "Desconectar pasta": ["Disconnect folder", "Desconectar carpeta"],
  Desinstalar: ["Uninstall", "Desinstalar"],
  "Acesso deste plugin": ["This plugin's access", "Acceso de este plugin"],
  "Este plugin foi instalado localmente. O ContentFlow executa seu código em um processo separado e entrega somente os recursos declarados abaixo.":
    [
      "This plugin was installed locally. ContentFlow runs its code in a separate process and provides only the resources declared below.",
      "Este plugin se instaló localmente. ContentFlow ejecuta su código en un proceso separado y proporciona solo los recursos declarados abajo.",
    ],
  "Hosts declarados": ["Declared hosts", "Hosts declarados"],
  "O núcleo aplica esta lista ao importar artifacts remotos. O Permission Model do Node 26 ainda não restringe por host a rede usada diretamente pelo código do plugin.":
    [
      "The core applies this list when importing remote artifacts. The Node 26 Permission Model does not yet restrict by host the network used directly by plugin code.",
      "El núcleo aplica esta lista al importar artefactos remotos. El modelo de permisos de Node 26 todavía no restringe por host la red utilizada directamente por el código del plugin.",
    ],
  "Acesso irrestrito à rede: este plugin comunitário pediu network sem declarar hosts. Ative apenas se você confia na origem e no código.":
    [
      "Unrestricted network access: this community plugin requested network access without declaring hosts. Enable it only if you trust its source and code.",
      "Acceso de red sin restricciones: este plugin comunitario solicitó acceso a la red sin declarar hosts. Actívalo solo si confías en su origen y código.",
    ],
  "Reinicie o ContentFlow com Node 26 antes de ativar código não confiável. O runtime atual não consegue impor o bloqueio técnico de rede da sandbox.":
    [
      "Restart ContentFlow with Node 26 before enabling untrusted code. The current runtime cannot enforce the sandbox's technical network restriction.",
      "Reinicia ContentFlow con Node 26 antes de activar código no confiable. El runtime actual no puede imponer la restricción técnica de red del sandbox.",
    ],
  "Acesso avançado: programas externos e bibliotecas nativas podem agir com as permissões normais da sua conta no computador. Ative apenas se você confia na origem e no código.":
    [
      "Advanced access: external programs and native libraries can act with your account's normal permissions on this computer. Enable it only if you trust its source and code.",
      "Acceso avanzado: los programas externos y las bibliotecas nativas pueden actuar con los permisos normales de tu cuenta en este equipo. Actívalo solo si confías en su origen y código.",
    ],
  "Desativar plugin": ["Disable plugin", "Desactivar plugin"],
  "Ativar e permitir": ["Enable and allow", "Activar y permitir"],
  "Pacote de Métodos exportado": ["Methods package exported", "Paquete de Métodos exportado"],
  Destino: ["Destination", "Destino"],
  "Já existe um Método neste processo. Marque para substituí-lo.": [
    "A Method already exists for this process. Select it to replace it.",
    "Ya existe un Método para este proceso. Selecciónalo para reemplazarlo.",
  ],
  "Criar e importar": ["Create and import", "Crear e importar"],
  "Importar selecionados": ["Import selected", "Importar seleccionados"],
  "Processo anterior:": ["Previous process:", "Proceso anterior:"],
  "Coleção estratégica:": ["Strategic collection:", "Colección estratégica:"],
  " (obrigatório)": [" (required)", " (obligatorio)"],
  " (opcional)": [" (optional)", " (opcional)"],
  "Foi encontrada uma coleção com esse nome; confirme o vínculo e o schema.": [
    "A collection with this name was found; confirm the link and schema.",
    "Se encontró una colección con este nombre; confirma el vínculo y el esquema.",
  ],
  "Nenhuma dependência externa foi declarada.": [
    "No external dependency was declared.",
    "No se declaró ninguna dependencia externa.",
  ],
  "Acessar a internet": ["Access the internet", "Acceder a Internet"],
  "Ler arquivos liberados": ["Read allowed files", "Leer archivos permitidos"],
  "Criar arquivos do projeto": ["Create project files", "Crear archivos del proyecto"],
  "Executar programas como FFmpeg": [
    "Run programs such as FFmpeg",
    "Ejecutar programas como FFmpeg",
  ],
  "Usar processamento paralelo": ["Use parallel processing", "Usar procesamiento paralelo"],
  "Usar bibliotecas nativas": ["Use native libraries", "Usar bibliotecas nativas"],
  "Revise o destino, os conflitos e a preparação necessária.": [
    "Review the destination, conflicts, and required preparation.",
    "Revisa el destino, los conflictos y la preparación necesaria.",
  ],
  "Selecione o destino": ["Select the destination", "Selecciona el destino"],
  "Criar um Canal novo": ["Create a new Channel", "Crear un Canal nuevo"],
  "Método incluído": ["Method included", "Método incluido"],
  "Métodos incluídos": ["Methods included", "Métodos incluidos"],
  "com suas capas.": ["with their covers.", "con sus portadas."],
  "(obrigatório)": ["(required)", "(obligatorio)"],
  "(opcional)": ["(optional)", "(opcional)"],
  opcional: ["optional", "opcional"],
  number: ["number", "número"],
  textarea: ["long text", "texto largo"],
  text: ["text", "texto"],
  select: ["selection", "selección"],
  "O Canal organiza Métodos, Projetos e referências sem depender de serviços externos.": [
    "A Channel organizes Methods, Projects, and references without relying on external services.",
    "Un Canal organiza Métodos, Proyectos y referencias sin depender de servicios externos.",
  ],
  "Nome do canal": ["Channel name", "Nombre del canal"],
  "Identificador ou @ (opcional)": ["Identifier or @ (optional)", "Identificador o @ (opcional)"],
  "Serve como referência local do canal.": [
    "Used as the Channel's local reference.",
    "Se utiliza como referencia local del Canal.",
  ],
  "Criar canal": ["Create channel", "Crear canal"],
  "Configure o que o bloco recebe, faz e entrega, além de quem executa a ação.": [
    "Configure what the block receives, does, and outputs, as well as who performs the action.",
    "Configura lo que el bloque recibe, hace y entrega, además de quién realiza la acción.",
  ],
  "O QUE FAZ": ["WHAT IT DOES", "QUÉ HACE"],
  "Ação e instrução": ["Action and instructions", "Acción e instrucciones"],
  "Dê um nome claro ao bloco e registre o prompt ou a orientação usada para realizar esta ação.": [
    "Give the block a clear name and record the prompt or guidance used to perform this action.",
    "Dale al bloque un nombre claro y registra el prompt o la orientación para realizar esta acción.",
  ],
  "Nome da ação": ["Action name", "Nombre de la acción"],
  "Prompt do bloco": ["Block prompt", "Prompt del bloque"],
  "Esta é a instrução principal enviada ao executor. Use variáveis para inserir as informações recebidas pelo bloco.":
    [
      "This is the main instruction sent to the executor. Use variables to insert information received by the block.",
      "Esta es la instrucción principal enviada al ejecutor. Usa variables para insertar la información recibida por el bloque.",
    ],
  "Inserir variável": ["Insert variable", "Insertar variable"],
  "Cada entrada possui uma variável vinculada no prompt. Apagar a variável remove a entrada; remover ou renomear a entrada também atualiza a variável.":
    [
      "Each input has a variable linked in the prompt. Deleting the variable removes the input; removing or renaming the input also updates the variable.",
      "Cada entrada tiene una variable vinculada en el prompt. Borrar la variable elimina la entrada; eliminar o renombrar la entrada también actualiza la variable.",
    ],
  "QUEM EXECUTA": ["WHO RUNS IT", "QUIÉN LO EJECUTA"],
  "Escolha se esta ação será realizada por uma pessoa, por IA ou por uma operação de código.": [
    "Choose whether this action will be performed by a person, AI, or a code operation.",
    "Elige si esta acción la realizará una persona, una IA o una operación de código.",
  ],
  "O QUE PRECISA": ["WHAT IT NEEDS", "QUÉ NECESITA"],
  "Coleção e contexto": ["Collection and context", "Colección y contexto"],
  "Indique onde estão as opções que já existem e, se necessário, quais informações ajudam na escolha.":
    [
      "Indicate where the existing options are and, if needed, what information helps with the choice.",
      "Indica dónde están las opciones existentes y, si es necesario, qué información ayuda en la elección.",
    ],
  "Obrigatório:": ["Required:", "Obligatorio:"],
  "Escolher sempre seleciona entre itens preexistentes desta coleção. Para decidir entre resultados produzidos durante o método, use um bloco Validar.":
    [
      "Choose always selects from existing items in this collection. To decide between results produced during the method, use a Validate block.",
      "Elegir siempre selecciona entre elementos existentes de esta colección. Para decidir entre resultados producidos durante el método, usa un bloque Validar.",
    ],
  "Entradas de contexto": ["Context inputs", "Entradas de contexto"],
  "Opcional. Cada entrada é vinculada à sua variável no prompt para manter a configuração explícita e sem duplicidade.":
    [
      "Optional. Each input is linked to its variable in the prompt to keep the configuration explicit and avoid duplication.",
      "Opcional. Cada entrada se vincula a su variable en el prompt para mantener la configuración explícita y sin duplicados.",
    ],
  "Adicionar entrada": ["Add input", "Añadir entrada"],
  "Considerar escolhas anteriores": [
    "Consider previous choices",
    "Considerar elecciones anteriores",
  ],
  "Consulte o que este mesmo bloco escolheu nos projetos anteriores do canal.": [
    "Consult what this same block chose in previous Channel projects.",
    "Consulta lo que este mismo bloque eligió en proyectos anteriores del Canal.",
  ],
  Últimos: ["Latest", "Últimos"],
  "Nenhuma entrada adicional. Adicione somente quando esta ação precisar de um resultado anterior como contexto.":
    [
      "No additional input. Add one only when this action needs a previous result as context.",
      "No hay entradas adicionales. Añade una solo cuando esta acción necesite un resultado anterior como contexto.",
    ],
  "O QUE ENTREGA": ["WHAT IT OUTPUTS", "QUÉ ENTREGA"],
  "Item escolhido": ["Selected item", "Elemento elegido"],
  "O item selecionado e os campos definidos na coleção ficam disponíveis para os próximos blocos.":
    [
      "The selected item and the fields defined in the collection become available to subsequent blocks.",
      "El elemento seleccionado y los campos definidos en la colección quedan disponibles para los bloques siguientes.",
    ],
  "A estrutura desta entrega acompanha a coleção estratégica vinculada acima.": [
    "The structure of this output follows the strategic collection linked above.",
    "La estructura de esta salida sigue la colección estratégica vinculada arriba.",
  ],
  "Plugin e capacidade": ["Plugin and capability", "Plugin y capacidad"],
  "Escolha a ferramenta que realizará esta ação com o contrato definido acima.": [
    "Choose the tool that will perform this action using the contract defined above.",
    "Elige la herramienta que realizará esta acción con el contrato definido arriba.",
  ],
  "A instrução do bloco define o que deve ser feito. Os templates editáveis do plugin definem como essa instrução e o contexto são montados e enviados ao provedor.":
    [
      "The block instructions define what must be done. The plugin's editable templates define how those instructions and context are assembled and sent to the provider.",
      "Las instrucciones del bloque definen qué debe hacerse. Las plantillas editables del plugin definen cómo se ensamblan y envían al proveedor esas instrucciones y el contexto.",
    ],
  "O que faz": ["What it does", "Qué hace"],
  "Quem executa": ["Who runs it", "Quién lo ejecuta"],
  "O que precisa": ["What it needs", "Qué necesita"],
  "O que entrega": ["What it outputs", "Qué entrega"],
  "Informações de entrada": ["Input information", "Información de entrada"],
  "Informações para a busca": ["Search information", "Información para la búsqueda"],
  "Defina apenas as entradas adicionais que esta ação precisa.": [
    "Define only the additional inputs this action needs.",
    "Define solo las entradas adicionales que necesita esta acción.",
  ],
  "Defina o que precisa estar disponível antes desta ação começar. Cada entrada cria e mantém sua variável correspondente no prompt.":
    [
      "Define what must be available before this action begins. Each input creates and maintains its corresponding variable in the prompt.",
      "Define qué debe estar disponible antes de que comience esta acción. Cada entrada crea y mantiene su variable correspondiente en el prompt.",
    ],
  "Considerar criações anteriores": [
    "Consider previous creations",
    "Considerar creaciones anteriores",
  ],
  "Use como contexto os resultados finais deste processo nos projetos anteriores do canal.": [
    "Use the final results of this process from previous Channel projects as context.",
    "Usa como contexto los resultados finales de este proceso en proyectos anteriores del Canal.",
  ],
  Automático: ["Automatic", "Automático"],
  Formato: ["Format", "Formato"],
  "Resultado desta ação": ["Result of this action", "Resultado de esta acción"],
  "Resultados encontrados": ["Results found", "Resultados encontrados"],
  "Cada entrega fica disponível para os próximos blocos.": [
    "Each output becomes available to subsequent blocks.",
    "Cada salida queda disponible para los bloques siguientes.",
  ],
  "Defina o que ficará pronto quando esta ação terminar e poderá ser usado pelos próximos blocos.":
    [
      "Define what will be ready when this action ends and can be used by subsequent blocks.",
      "Define qué estará listo cuando termine esta acción y podrá ser usado por los bloques siguientes.",
    ],
  "Adicionar entrega": ["Add output", "Añadir salida"],
  "Orientação para a pessoa": ["Guidance for the person", "Orientación para la persona"],
  "Resultado que será validado": ["Result to validate", "Resultado que se validará"],
  "Escolha uma entrega anterior, defina a decisão esperada e o que acontece quando ela é reprovada.":
    [
      "Choose a previous output, define the expected decision, and what happens if it is rejected.",
      "Elige una salida anterior, define la decisión esperada y qué sucede si se rechaza.",
    ],
  "Decisão da validação": ["Validation decision", "Decisión de la validación"],
  "A aprovação, reprovação ou seleção feita aqui fica disponível como resultado deste bloco.": [
    "The approval, rejection, or selection made here becomes available as this block's result.",
    "La aprobación, el rechazo o la selección realizada aquí queda disponible como resultado de este bloque.",
  ],
  "O formato da decisão acompanha o modo de validação escolhido acima.": [
    "The decision format follows the validation mode selected above.",
    "El formato de la decisión sigue el modo de validación elegido arriba.",
  ],
  "Instrução da operação": ["Operation instructions", "Instrucciones de la operación"],
  "Entrega anterior": ["Previous output", "Salida anterior"],
  "Processo, bloco e entrega": ["Process, block, and output", "Proceso, bloque y salida"],
  "Configurações avançadas do executor": [
    "Advanced executor settings",
    "Configuración avanzada del ejecutor",
  ],
  "Selecione quem executará esta ação": [
    "Select who will perform this action",
    "Selecciona quién ejecutará esta acción",
  ],
  "Configuração salva": ["Saved configuration", "Configuración guardada"],
  Perfis: ["Profiles", "Perfiles"],
  "Configurar plugin executor": ["Configure runner plugin", "Configurar plugin ejecutor"],
  "Fechar configuração do plugin": [
    "Close plugin configuration",
    "Cerrar configuración del plugin",
  ],
  "Voltar ao bloco": ["Back to block", "Volver al bloque"],
  "Revise o executor, o contrato e as configurações locais desta ação.": [
    "Review the runner, contract, and local settings for this action.",
    "Revisa el ejecutor, el contrato y la configuración local de esta acción.",
  ],
  "A configuração histórica foi preservada, mas o plugin não está instalado.": [
    "The saved historical configuration was preserved, but the plugin is not installed.",
    "La configuración histórica guardada se conservó, pero el plugin no está instalado.",
  ],
  "A configuração histórica foi preservada, mas o plugin está desativado ou indisponível.": [
    "The saved historical configuration was preserved, but the plugin is disabled or unavailable.",
    "La configuración histórica guardada se conservó, pero el plugin está desactivado o no disponible.",
  ],
  "Escape fecha a janela e descarta alterações não aplicadas.": [
    "Escape closes the window and discards unapplied changes.",
    "Escape cierra la ventana y descarta los cambios no aplicados.",
  ],
  "Requer ajustes": ["Needs attention", "Requiere ajustes"],
  "Pronto para executar": ["Ready to run", "Listo para ejecutar"],
  "Revise o contrato antes de executar": [
    "Review the contract before running",
    "Revisa el contrato antes de ejecutar",
  ],
  "O plugin está recebendo tudo o que precisa": [
    "The plugin is receiving everything it needs",
    "El plugin está recibiendo todo lo que necesita",
  ],
  "Escolha como as entradas e entregas ambíguas serão usadas pelo plugin.": [
    "Choose how ambiguous inputs and outputs will be used by the plugin.",
    "Elige cómo usará el plugin las entradas y salidas ambiguas.",
  ],
  "Entradas, entregas e formatos são compatíveis com esta capacidade.": [
    "Inputs, outputs, and formats are compatible with this capability.",
    "Las entradas, salidas y formatos son compatibles con esta capacidad.",
  ],
  "Dados usados pelo plugin": ["Data used by the plugin", "Datos usados por el plugin"],
  "Prévia do envio à IA": ["AI delivery preview", "Vista previa del envío a la IA"],
  "Este é o formato que o plugin declarou que enviará. As variáveis serão substituídas pelos dados do Projeto na execução.":
    [
      "This is the format the plugin declares it will send. Variables are replaced with Project data during execution.",
      "Este es el formato que el plugin declara que enviará. Las variables se sustituyen por los datos del Proyecto durante la ejecución.",
    ],
  "Este plugin ainda não declarou seu formato próprio. A prévia mostra a instrução e os dados que o núcleo encaminhará ao executor.":
    [
      "This plugin has not declared its own format yet. The preview shows the instruction and data the core will pass to the runner.",
      "Este plugin aún no ha declarado su propio formato. La vista previa muestra la instrucción y los datos que el núcleo enviará al ejecutor.",
    ],
  "Escolha necessária": ["Selection required", "Selección necesaria"],
  "Como o plugin usará este dado?": [
    "How will the plugin use this data?",
    "¿Cómo usará el plugin este dato?",
  ],
  "Nenhuma porta aceita este formato.": [
    "No port accepts this format.",
    "Ningún puerto acepta este formato.",
  ],
  "O que o plugin entregará aqui?": [
    "What will the plugin output here?",
    "¿Qué entregará el plugin aquí?",
  ],
  "Parâmetros do prompt": ["Prompt parameters", "Parámetros del prompt"],
  "Novo parâmetro": ["New parameter", "Nuevo parámetro"],
  "Adicionar parâmetro": ["Add parameter", "Añadir parámetro"],
  chave: ["key", "clave"],
  "Uma vez": ["Once", "Una vez"],
  "Como executar": ["How to run", "Cómo ejecutar"],
  "Valores reutilizáveis no prompt como {{parameters.chave}}. Eles ficam salvos no Método.": [
    "Reusable prompt values such as {{parameters.key}}. They are saved in the Method.",
    "Valores reutilizables en el prompt como {{parameters.clave}}. Se guardan en el Método.",
  ],
  "Automático conforme a entrada": ["Automatic based on input", "Automático según la entrada"],
  "Uma vez por item, na mesma conversa": [
    "Once per item, in the same conversation",
    "Una vez por elemento, en la misma conversación",
  ],
  "Envia cada item em ordem e mantém todos na mesma conversa do provedor.": [
    "Sends each item in order and keeps them in the same provider conversation.",
    "Envía cada elemento en orden y los mantiene en la misma conversación del proveedor.",
  ],
  "Usa sequência quando a porta de estrutura recebe vários itens; caso contrário, envia uma vez.": [
    "Uses a sequence when the structure port receives multiple items; otherwise, sends once.",
    "Usa una secuencia cuando el puerto de estructura recibe varios elementos; de lo contrario, envía una vez.",
  ],
  "Executa este bloco uma única vez com todo o contexto recebido.": [
    "Runs this block once with all received context.",
    "Ejecuta este bloque una vez con todo el contexto recibido.",
  ],
  canal: ["channel", "canal"],
  canais: ["channels", "canales"],
  "Principal em": ["Primary in", "Principal en"],
  "Fallback em": ["Fallback in", "Alternativo en"],
  Ver: ["View", "Ver"],
  uso: ["usage", "uso"],
  usos: ["usages", "usos"],
};

const textStates = new WeakMap<Text, { source: string; lastApplied: string }>();
const attributeStates = new WeakMap<
  Element,
  Map<string, { source: string; lastApplied: string }>
>();

function phrase(source: string, language: AppLanguage) {
  if (language === "pt-BR") return source;
  const translation = PHRASES[source];
  return translation?.[language === "en" ? 0 : 1] ?? source;
}

function translateDynamic(source: string, language: AppLanguage): string {
  if (language === "pt-BR") return source;
  const exact = phrase(source, language);
  if (exact !== source) return exact;
  if (source.includes(" · ")) {
    const fragments = source.split(" · ").map((fragment) => fragment.trim());
    if (fragments.every((fragment) => Object.hasOwn(PHRASES, fragment))) {
      return fragments.map((fragment) => phrase(fragment, language)).join(" · ");
    }
  }

  const sentenceFragment = source.match(/^([.!?]\s+)(.+)$/);
  if (sentenceFragment) {
    const translatedFragment = phrase(sentenceFragment[2], language);
    if (translatedFragment !== sentenceFragment[2]) {
      return `${sentenceFragment[1]}${translatedFragment}`;
    }
  }

  const translatedProcess = (value: string) => phrase(value, language);
  let match = source.match(/^(\d+) ativos$/);
  if (match) return language === "en" ? `${match[1]} active` : `${match[1]} activos`;
  match = source.match(/^(.+?)\s+inscritos$/);
  if (match) return language === "en" ? `${match[1]} subscribers` : `${match[1]} suscriptores`;
  match = source.match(/^(\d+) (item|itens)$/);
  if (match) {
    if (language === "en") return `${match[1]} ${match[1] === "1" ? "item" : "items"}`;
    return `${match[1]} ${match[1] === "1" ? "elemento" : "elementos"}`;
  }
  match = source.match(/^(\d+) (bloco|blocos)$/);
  if (match) {
    if (language === "en") return `${match[1]} ${match[1] === "1" ? "block" : "blocks"}`;
    return `${match[1]} ${match[1] === "1" ? "bloque" : "bloques"}`;
  }
  match = source.match(/^(\d+) (saída|saídas)$/);
  if (match) {
    if (language === "en") return `${match[1]} ${match[1] === "1" ? "output" : "outputs"}`;
    return `${match[1]} ${match[1] === "1" ? "salida" : "salidas"}`;
  }
  match = source.match(/^(\d+) (entrega|entregas)$/);
  if (match) {
    if (language === "en") return `${match[1]} ${match[1] === "1" ? "output" : "outputs"}`;
    return `${match[1]} ${match[1] === "1" ? "salida" : "salidas"}`;
  }
  match = source.match(/^(\d+) de (\d+) processos configurados$/);
  if (match)
    return language === "en"
      ? `${match[1]} of ${match[2]} processes configured`
      : `${match[1]} de ${match[2]} procesos configurados`;
  match = source.match(/^(\d+) plugins$/);
  if (match) return `${match[1]} plugins`;
  match = source.match(/^Coleção: (.+)$/);
  if (match) return language === "en" ? `Collection: ${match[1]}` : `Colección: ${match[1]}`;
  match = source.match(/^Entrega: (.+)$/);
  if (match) return language === "en" ? `Output: ${match[1]}` : `Salida: ${match[1]}`;
  match = source.match(/^Entrada · (.+)$/);
  if (match) return language === "en" ? `Input · ${match[1]}` : `Entrada · ${match[1]}`;
  match = source.match(/^Entrega · (.+)$/);
  if (match) return language === "en" ? `Output · ${match[1]}` : `Salida · ${match[1]}`;
  match = source.match(/^Parâmetros do prompt \((\d+)\)$/);
  if (match)
    return language === "en"
      ? `Prompt parameters (${match[1]})`
      : `Parámetros del prompt (${match[1]})`;
  match = source.match(/^Nenhuma porta aceita o formato (.+)\.$/);
  if (match)
    return language === "en"
      ? `No port accepts the ${match[1]} format.`
      : `Ningún puerto acepta el formato ${match[1]}.`;
  match = source.match(/^Falta uma entrada para: (.+)\.$/);
  if (match)
    return language === "en"
      ? `An input is missing for: ${match[1]}.`
      : `Falta una entrada para: ${match[1]}.`;
  match = source.match(/^Usa: (.+)$/);
  if (match) {
    const translatedUsage = match[1]
      .split(" · ")
      .map((item) => phrase(item, language))
      .join(" · ");
    return language === "en" ? `Uses: ${translatedUsage}` : `Usa: ${translatedUsage}`;
  }
  match = source.match(/^Revise o método de (.+) para liberar a execução\.$/);
  if (match)
    return language === "en"
      ? `Review the ${translatedProcess(match[1])} method to enable execution.`
      : `Revisa el método de ${translatedProcess(match[1])} para habilitar la ejecución.`;
  match = source.match(/^Bloco (\d+) de (\d+)$/);
  if (match)
    return language === "en"
      ? `Block ${match[1]} of ${match[2]}`
      : `Bloque ${match[1]} de ${match[2]}`;
  match = source.match(/^Método de (.+)$/);
  if (match)
    return language === "en"
      ? `${translatedProcess(match[1])} method`
      : `Método de ${translatedProcess(match[1])}`;
  match = source.match(
    /^(\d{2}) · (Tema|Título|Thumbnail|Roteiro|Narração e Áudio|Assets Visuais|Edição|Publicação)$/,
  );
  if (match) return `${match[1]} · ${translatedProcess(match[2])}`;
  match = source.match(/^Voltar para (.+)$/);
  if (match)
    return language === "en"
      ? `Back to ${translatedProcess(match[1])}`
      : `Volver a ${translatedProcess(match[1])}`;
  match = source.match(/^(\d+) de (\d+) projetos$/);
  if (match)
    return language === "en"
      ? `${match[1]} of ${match[2]} projects`
      : `${match[1]} de ${match[2]} proyectos`;
  match = source.match(/^(\d+) de (\d+)$/);
  if (match) return language === "en" ? `${match[1]} of ${match[2]}` : `${match[1]} de ${match[2]}`;
  match = source.match(/^(\d+) coleção e (\d+) itens$/);
  if (match)
    return language === "en"
      ? `${match[1]} collection and ${match[2]} items`
      : `${match[1]} colección y ${match[2]} elementos`;
  match = source.match(/^Há (\d+) (min|h|d)$/);
  if (match)
    return language === "en" ? `${match[1]}${match[2]} ago` : `Hace ${match[1]} ${match[2]}`;
  match = source.match(/^Cor (#[A-Fa-f0-9]{6})$/);
  if (match) return language === "en" ? `Color ${match[1]}` : `Color ${match[1]}`;
  match = source.match(/^Reorganizar (.+)$/);
  if (match) return language === "en" ? `Reorder ${match[1]}` : `Reordenar ${match[1]}`;
  match = source.match(/^Editar coleção (.+)$/);
  if (match)
    return language === "en" ? `Edit collection ${match[1]}` : `Editar colección ${match[1]}`;
  match = source.match(/^Novo item em (.+)$/);
  if (match) return language === "en" ? `New item in ${match[1]}` : `Nuevo elemento en ${match[1]}`;
  match = source.match(/^Excluir coleção (.+)$/);
  if (match)
    return language === "en" ? `Delete collection ${match[1]}` : `Eliminar colección ${match[1]}`;
  match = source.match(/^(\d+) permissões declaradas$/);
  if (match)
    return language === "en"
      ? `${match[1]} declared permissions`
      : `${match[1]} permisos declarados`;
  match = source.match(/^(\d+) tarefas humanas pendentes$/);
  if (match)
    return language === "en"
      ? `${match[1]} pending human tasks`
      : `${match[1]} tareas humanas pendientes`;
  match = source.match(/^(\d+) erros de execução e (\d+) tarefas humanas pendentes$/);
  if (match)
    return language === "en"
      ? `${match[1]} execution errors and ${match[2]} pending human tasks`
      : `${match[1]} errores de ejecución y ${match[2]} tareas humanas pendientes`;
  match = source.match(/^(\d+) (pendente|pendentes)$/);
  if (match) {
    if (language === "en")
      return `${match[1]} ${match[1] === "1" ? "pending item" : "pending items"}`;
    return `${match[1]} ${match[1] === "1" ? "pendiente" : "pendientes"}`;
  }
  match = source.match(/^(\d+) perfis?$/);
  if (match)
    return language === "en"
      ? `${match[1]} ${match[1] === "1" ? "profile" : "profiles"}`
      : `${match[1]} ${match[1] === "1" ? "perfil" : "perfiles"}`;
  match = source.match(/^(\d+) (conexão|conexões)$/);
  if (match)
    return language === "en"
      ? `${match[1]} ${match[1] === "1" ? "connection" : "connections"}`
      : `${match[1]} ${match[1] === "1" ? "conexión" : "conexiones"}`;
  match = source.match(/^(\d+) de (\d+) credenciais configuradas$/);
  if (match)
    return language === "en"
      ? `${match[1]} of ${match[2]} credentials configured`
      : `${match[1]} de ${match[2]} credenciales configuradas`;
  match = source.match(/^de (\d+)$/);
  if (match) return language === "en" ? `of ${match[1]}` : `de ${match[1]}`;
  match = source.match(/^(\d+) Métodos incluídos, com suas capas\.$/);
  if (match)
    return language === "en"
      ? `${match[1]} Methods included, with their covers.`
      : `${match[1]} Métodos incluidos, con sus portadas.`;
  match = source.match(
    /^Métodos de (.+)\. Revise o destino, os conflitos e a preparação necessária\.$/,
  );
  if (match)
    return language === "en"
      ? `Methods from ${match[1]}. Review the destination, conflicts, and required preparation.`
      : `Métodos de ${match[1]}. Revisa el destino, los conflictos y la preparación necesaria.`;
  match = source.match(/^Métodos de (.+)$/);
  if (match) return language === "en" ? `Methods from ${match[1]}` : `Métodos de ${match[1]}`;
  match = source.match(/^, entrega “(.+)”$/);
  if (match) return language === "en" ? `, output “${match[1]}”` : `, salida “${match[1]}”`;
  match = source.match(/^Configurações avançadas do executor \((\d+)\)$/);
  if (match)
    return language === "en"
      ? `Advanced executor settings (${match[1]})`
      : `Configuración avanzada del ejecutor (${match[1]})`;
  match = source.match(/^(.+) para teste\*$/);
  if (match) return language === "en" ? `${match[1]} for testing*` : `${match[1]} para la prueba*`;
  match = source.match(/^(\d+) canais?$/);
  if (match)
    return language === "en"
      ? `${match[1]} ${match[1] === "1" ? "channel" : "channels"}`
      : `${match[1]} ${match[1] === "1" ? "canal" : "canales"}`;
  match = source.match(/^Principal em (\d+)$/);
  if (match) return language === "en" ? `Primary in ${match[1]}` : `Principal en ${match[1]}`;
  match = source.match(/^Fallback em (\d+)$/);
  if (match) return language === "en" ? `Fallback in ${match[1]}` : `Alternativo en ${match[1]}`;
  match = source.match(/^Ver (\d+) usos?$/);
  if (match)
    return language === "en"
      ? `View ${match[1]} ${match[1] === "1" ? "usage" : "usages"}`
      : `Ver ${match[1]} ${match[1] === "1" ? "uso" : "usos"}`;
  match = source.match(/^Já vinculado a (\d+) plugins?\.$/);
  if (match)
    return language === "en"
      ? `Already linked to ${match[1]} ${match[1] === "1" ? "plugin" : "plugins"}.`
      : `Ya está vinculado a ${match[1]} ${match[1] === "1" ? "plugin" : "plugins"}.`;
  match = source.match(
    /^Vincular (.+) a (.+)\? Este plugin poderá usar a sessão local já existente neste perfil\.$/,
  );
  if (match)
    return language === "en"
      ? `Link ${match[1]} to ${match[2]}? This plugin will be able to use the local session already stored in this profile.`
      : `¿Vincular ${match[1]} a ${match[2]}? Este plugin podrá usar la sesión local ya guardada en este perfil.`;
  match = source.match(
    /^Desvincular (.+) deste plugin\? O perfil e sua sessão local serão preservados\.$/,
  );
  if (match)
    return language === "en"
      ? `Unlink ${match[1]} from this plugin? The profile and its local session will be preserved.`
      : `¿Desvincular ${match[1]} de este plugin? Se conservarán el perfil y su sesión local.`;
  return source;
}

export function translate(source: string, language: AppLanguage) {
  const leading = source.match(/^\s*/)?.[0] ?? "";
  const trailing = source.match(/\s*$/)?.[0] ?? "";
  const core = source.trim();
  if (!core) return source;
  const normalizedCore = core.replace(/\s+/g, " ");
  const translated = translateDynamic(normalizedCore, language);
  const nextCore = translated === normalizedCore && normalizedCore !== core ? core : translated;
  return `${leading}${nextCore}${trailing}`;
}

function shouldIgnore(node: Node) {
  const parent = node instanceof Element ? node : node.parentElement;
  return Boolean(parent?.closest("[data-i18n-ignore], code, pre, script, style"));
}

function translateTextNode(node: Text, language: AppLanguage) {
  if (shouldIgnore(node)) return;
  const current = node.nodeValue ?? "";
  const state = textStates.get(node);
  const source = state && current === state.lastApplied ? state.source : current;
  const next = translate(source, language);
  textStates.set(node, { source, lastApplied: next });
  if (current !== next) node.nodeValue = next;
}

const TRANSLATED_ATTRIBUTES = ["aria-label", "placeholder", "title"] as const;

function translateElementAttributes(element: Element, language: AppLanguage) {
  if (shouldIgnore(element)) return;
  let states = attributeStates.get(element);
  if (!states) {
    states = new Map();
    attributeStates.set(element, states);
  }
  for (const attribute of TRANSLATED_ATTRIBUTES) {
    const current = element.getAttribute(attribute);
    if (!current) continue;
    const state = states.get(attribute);
    const source = state && current === state.lastApplied ? state.source : current;
    const next = translate(source, language);
    states.set(attribute, { source, lastApplied: next });
    if (current !== next) element.setAttribute(attribute, next);
  }
}

function translateTree(root: Node, language: AppLanguage) {
  if (root instanceof Text) {
    translateTextNode(root, language);
    return;
  }
  if (root instanceof Element) translateElementAttributes(root, language);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  let current = walker.nextNode();
  while (current) {
    if (current instanceof Text) translateTextNode(current, language);
    else if (current instanceof Element) translateElementAttributes(current, language);
    current = walker.nextNode();
  }
}

export function AppPreferencesProvider({ children }: { children: ReactNode }) {
  const [preferences, setPreferences] = useState(DEFAULT_PREFERENCES);
  const [ready, setReady] = useState(false);
  const persistenceQueue = useRef(Promise.resolve());
  const hasLocalChange = useRef(false);

  useEffect(() => {
    let active = true;
    void fetch("/api/preferences")
      .then(async (response) => {
        if (!response.ok) throw new Error("Preferences API unavailable");
        return (await response.json()) as AppPreferences;
      })
      .then((stored) => {
        if (active && !hasLocalChange.current) {
          setPreferences({ ...DEFAULT_PREFERENCES, ...stored });
        }
      })
      .catch((error) => console.error(error))
      .finally(() => {
        if (active) setReady(true);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("light", preferences.theme === "light");
    document.documentElement.classList.toggle("dark", preferences.theme === "dark");
    document.documentElement.lang = preferences.language;
    const themeColor = document.querySelector('meta[name="theme-color"]');
    themeColor?.setAttribute("content", preferences.theme === "light" ? "#F5F6F8" : "#18191B");
  }, [preferences]);

  useEffect(() => {
    translateTree(document.body, preferences.language);
    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.type === "characterData")
          translateTextNode(mutation.target as Text, preferences.language);
        if (mutation.type === "attributes" && mutation.target instanceof Element) {
          translateElementAttributes(mutation.target, preferences.language);
        }
        mutation.addedNodes.forEach((node) => translateTree(node, preferences.language));
      }
    });
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: [...TRANSLATED_ATTRIBUTES],
    });
    return () => observer.disconnect();
  }, [preferences.language]);

  const updatePreferences = useCallback((patch: Partial<AppPreferences>) => {
    hasLocalChange.current = true;
    setPreferences((current) => {
      const next = { ...current, ...patch };
      persistenceQueue.current = persistenceQueue.current
        .catch(() => undefined)
        .then(async () => {
          const response = await fetch("/api/preferences", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(next),
          });
          if (!response.ok) throw new Error("Could not save preferences");
        })
        .catch((error) => console.error(error));
      return next;
    });
  }, []);

  const value = useMemo<PreferencesContextValue>(
    () => ({
      ...preferences,
      ready,
      setTheme: (theme) => updatePreferences({ theme }),
      setLanguage: (language) => updatePreferences({ language }),
      setNotificationSound: (notificationSound) => updatePreferences({ notificationSound }),
      setSystemNotifications: (systemNotifications) => updatePreferences({ systemNotifications }),
      setMethodsLibraryView: (methodsLibraryView) => updatePreferences({ methodsLibraryView }),
      t: (source) => translate(source, preferences.language),
    }),
    [preferences, ready, updatePreferences],
  );

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}

export function useAppPreferences() {
  const context = useContext(PreferencesContext);
  if (!context) throw new Error("useAppPreferences must be used inside AppPreferencesProvider");
  return context;
}
