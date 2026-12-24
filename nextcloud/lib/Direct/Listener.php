<?php

declare(strict_types=1);

namespace OCA\HomeElectricalPlans\Direct;

use OCA\Files\Event\LoadAdditionalScriptsEvent;
use OCA\HomeElectricalPlans\AppInfo\Application;
use OCP\App\IAppManager;
use OCP\AppFramework\Services\IInitialState;
use OCP\DirectEditing\RegisterDirectEditorEvent;
use OCP\EventDispatcher\Event;
use OCP\EventDispatcher\IEventListener;
use OCP\Files\Events\Node\NodeCopiedEvent;
use OCP\Files\Events\Node\NodeCreatedEvent;
use OCP\Files\Events\Node\NodeRenamedEvent;
use OCP\Files\Events\Node\NodeWrittenEvent;
use OCP\Files\File;
use OCP\IL10N;
use OCP\IURLGenerator;
use OCP\Server;
use OCP\Util;
use Psr\Log\LoggerInterface;

/**
 * Gives plans a file type of their own, so that the app of a phone and Files on the web know with what to open them.
 * Nextcloud goes by the last part of a name (.json) and takes no longer one, so the type is set after each write.
 * @template-implements IEventListener<Event>
 */
class Listener implements IEventListener {
	public function __construct(
		private IAppManager $apps,
		private IInitialState $state,
		private IURLGenerator $urls,
		private IL10N $l,
		private LoggerInterface $log,
	) {
	}

	public function handle(Event $event): void {
		if ($event instanceof RegisterDirectEditorEvent) {
			$event->register(Server::get(Editor::class));
		} elseif ($event instanceof LoadAdditionalScriptsEvent) {
			$url = $this->urls->linkToRoute(Application::APP_ID . '.page.index') . '?file=';
			$icon = (string)file_get_contents($this->apps->getAppPath(Application::APP_ID) . '/img/app-dark.svg');
			$this->state->provideInitialState('planfile', ['id' => Application::APP_ID, 'ext' => Application::EXT, 'label' => $this->l->t(Application::OPEN), 'url' => $url, 'icon' => $icon]);
			Util::addInitScript(Application::APP_ID, 'files');
		} elseif ($event instanceof NodeRenamedEvent || $event instanceof NodeCopiedEvent) {
			$this->type($event->getTarget());
		} elseif ($event instanceof NodeWrittenEvent || $event instanceof NodeCreatedEvent) {
			$this->type($event->getNode());
		}
	}

	private function type(mixed $node): void {
		try {
			if ($node instanceof File && str_ends_with($node->getName(), Application::EXT) && $node->getMimeType() !== Application::MIME) {
				$node->getStorage()->getCache()->update($node->getId(), ['mimetype' => Application::MIME]);
			}
		} catch (\Exception $e) { // the file itself is safe; it only has another picture and opens less easily
			$this->log->info('The type of a plan was not set', ['app' => Application::APP_ID, 'exception' => $e]);
		}
	}
}
