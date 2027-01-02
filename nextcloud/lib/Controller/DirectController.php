<?php

declare(strict_types=1);

namespace OCA\HomeElectricalPlans\Controller;

use OCA\HomeElectricalPlans\AppInfo\Application;
use OCA\HomeElectricalPlans\Direct\Keys;
use OCA\HomeElectricalPlans\Service\Frame;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\Attribute\BruteForceProtection;
use OCP\AppFramework\Http\Attribute\FrontpageRoute;
use OCP\AppFramework\Http\Attribute\NoCSRFRequired;
use OCP\AppFramework\Http\Attribute\PublicPage;
use OCP\AppFramework\Http\DataDisplayResponse;
use OCP\AppFramework\Http\JSONResponse;
use OCP\AppFramework\Http\Response;
use OCP\Files\File;
use OCP\Files\Folder;
use OCP\Files\InvalidPathException;
use OCP\Files\IRootFolder;
use OCP\Files\NotFoundException;
use OCP\Files\NotPermittedException;
use OCP\IRequest;
use OCP\IURLGenerator;
use OCP\IUser;
use OCP\IUserSession;
use OCP\Lock\ILockingProvider;
use OCP\Lock\LockedException;

/**
 * The app inside the Nextcloud app of a phone, where a page has no session: the key in the address says who it is (Direct/Keys.php).
 * It gives the plans in the folder of the opened file and nothing else. The answers are those of WebDAV, as far as
 * ui/common/cloud.js uses it: If-Match, 412, OC-ETag (ui/common/direct.js).
 */
class DirectController extends Controller {
	/** Names of their own: a field of the plan that is sent, such as id, would go before the one in the address. */
	private const KEY = ['planKey' => '[A-Za-z0-9]{64}'], FILE = ['planKey' => '[A-Za-z0-9]{64}', 'planId' => '\d+'];

	public function __construct(
		IRequest $request,
		private Keys $keys,
		private Frame $frame,
		private IRootFolder $root,
		private IUserSession $session,
		private IURLGenerator $urls,
		private ILockingProvider $locks,
	) {
		parent::__construct(Application::APP_ID, $request);
	}

	#[PublicPage]
	#[NoCSRFRequired]
	#[BruteForceProtection(action: 'planKey')]
	#[FrontpageRoute(verb: 'GET', url: '/direct/{planKey}', requirements: self::KEY)]
	public function page(string $planKey): Response {
		return $this->with($planKey, fn (File $file, IUser $user): Response => $this->frame->page($user, [
			'direct' => preg_replace('/\/files$/', '', $this->urls->linkToRoute(Application::APP_ID . '.direct.list', ['planKey' => $planKey])),
			'file' => (string)$file->getId(),
		]));
	}

	#[PublicPage]
	#[NoCSRFRequired]
	#[BruteForceProtection(action: 'planKey')]
	#[FrontpageRoute(verb: 'GET', url: '/direct/{planKey}/files', requirements: self::KEY)]
	public function list(string $planKey): Response {
		return $this->with($planKey, function (File $file, IUser $user, Folder $folder): Response {
			$plans = array_filter($folder->getDirectoryListing(), fn ($node): bool => $this->plan($node));
			return new JSONResponse(array_map(fn (File $f): array => $this->about($f, $user), array_values($plans)));
		});
	}

	#[PublicPage]
	#[NoCSRFRequired]
	#[BruteForceProtection(action: 'planKey')]
	#[FrontpageRoute(verb: 'POST', url: '/direct/{planKey}/files', requirements: self::KEY)]
	public function create(string $planKey): Response {
		return $this->with($planKey, function (File $file, IUser $user, Folder $folder): Response {
			$text = $this->body($folder);
			return $this->alone($folder->getId(), fn (): Response => new JSONResponse($this->about($folder->newFile($this->free($folder, (string)$this->request->getParam('called')), $text), $user)));
		});
	}

	#[PublicPage]
	#[NoCSRFRequired]
	#[BruteForceProtection(action: 'planKey')]
	#[FrontpageRoute(verb: 'GET', url: '/direct/{planKey}/files/{planId}/{planName}', requirements: self::FILE)]
	public function read(string $planKey, int $planId): Response {
		return $this->with($planKey, function (File $file, IUser $user, Folder $folder) use ($planId): Response {
			$plan = $this->find($folder, $planId);
			if ($this->request->getParam('about') !== null) {
				return new JSONResponse($this->about($plan, $user));
			}
			$rev = $this->rev($plan);
			return new DataDisplayResponse($plan->getContent(), 200, ['Content-Type' => 'application/json; charset=utf-8', 'OC-ETag' => $rev]);
		});
	}

	#[PublicPage]
	#[NoCSRFRequired]
	#[BruteForceProtection(action: 'planKey')]
	#[FrontpageRoute(verb: 'PUT', url: '/direct/{planKey}/files/{planId}/{planName}', requirements: self::FILE)]
	public function write(string $planKey, int $planId): Response {
		return $this->with($planKey, function (File $file, IUser $user, Folder $folder) use ($planId): Response {
			$text = $this->body($folder);
			return $this->alone($planId, function () use ($folder, $planId, $text): Response {
				$plan = $this->find($folder, $planId);
				if ($this->rev($plan) !== $this->request->getHeader('If-Match')) {
					return new JSONResponse([], Http::STATUS_PRECONDITION_FAILED);
				}
				$plan->putContent($text);
				return new JSONResponse([], 200, ['OC-ETag' => $this->rev($this->find($folder, $planId))]);
			});
		});
	}

	#[PublicPage]
	#[NoCSRFRequired]
	#[BruteForceProtection(action: 'planKey')]
	#[FrontpageRoute(verb: 'POST', url: '/direct/{planKey}/files/{planId}/{planName}', requirements: self::FILE)]
	public function rename(string $planKey, int $planId): Response {
		return $this->with($planKey, function (File $file, IUser $user, Folder $folder) use ($planId): Response {
			// also the lock of write(): that one has to write to the place it looked at
			return $this->alone($folder->getId(), fn (): Response => $this->alone($planId, function () use ($folder, $planId, $user): Response {
				$plan = $this->find($folder, $planId);
				$to = (string)$this->request->getParam('called');
				if ($plan->getName() !== $to) {
					$plan->move($folder->getPath() . '/' . $this->free($folder, $to));
				}
				return new JSONResponse($this->about($this->find($folder, $planId), $user));
			}));
		});
	}

	/** The pictures beside a plan, for an app that keeps them in a folder of its own. */
	#[PublicPage]
	#[NoCSRFRequired]
	#[BruteForceProtection(action: 'planKey')]
	#[FrontpageRoute(verb: 'GET', url: '/direct/{planKey}/photos/{photo}.jpg', requirements: self::KEY + ['photo' => '[\w-]{1,60}'])]
	public function photo(string $planKey, string $photo): Response {
		return $this->with($planKey, function (File $file, IUser $user, Folder $folder) use ($photo): Response {
			$picture = $folder->get($this->photos() . '/' . $photo . '.jpg');
			return $picture instanceof File ? new DataDisplayResponse($picture->getContent(), 200, ['Content-Type' => 'image/jpeg']) : new JSONResponse([], Http::STATUS_NOT_FOUND);
		});
	}

	#[PublicPage]
	#[NoCSRFRequired]
	#[BruteForceProtection(action: 'planKey')]
	#[FrontpageRoute(verb: 'PUT', url: '/direct/{planKey}/photos/{photo}.jpg', requirements: self::KEY + ['photo' => '[\w-]{1,60}'])]
	public function keepPhoto(string $planKey, string $photo): Response {
		return $this->with($planKey, function (File $file, IUser $user, Folder $folder) use ($photo): Response {
			$name = $this->photos();
			$photos = $folder->nodeExists($name) ? $folder->get($name) : $folder->newFolder($name);
			$data = (string)file_get_contents('php://input');
			if (!$photos instanceof Folder || !str_starts_with($data, "\xFF\xD8\xFF")) {
				return new JSONResponse([], Http::STATUS_BAD_REQUEST);
			}
			$this->room($folder, $data);
			if (!$photos->nodeExists($photo . '.jpg')) {
				$photos->newFile($photo . '.jpg', $data);
			}
			return new JSONResponse([]);
		});
	}

	private function photos(): string {
		return Application::PHOTOS ?: throw new NotFoundException();
	}

	/**
	 * Do something as the user of the key, for this request only: a session never starts.
	 * @param \Closure(File, IUser, Folder): Response $do
	 */
	private function with(string $key, \Closure $do): Response {
		$found = $this->keys->find($key);
		if ($found === null) {
			$response = new JSONResponse([], Http::STATUS_UNAUTHORIZED);
			$response->throttle();
			return $response;
		}
		[$user, $id] = $found;
		$before = $this->session->getUser();
		$this->session->setVolatileActiveUser($user);
		try {
			$file = $this->root->getUserFolder($user->getUID())->getFirstNodeById($id);
			if (!$file instanceof File) {
				throw new NotFoundException();
			}
			return $do($file, $user, $file->getParent());
		} catch (NotFoundException) {
			return new JSONResponse([], Http::STATUS_NOT_FOUND);
		} catch (NotPermittedException|InvalidPathException) {
			return new JSONResponse([], Http::STATUS_FORBIDDEN);
		} catch (LockedException) {
			return new JSONResponse([], Http::STATUS_LOCKED);
		} catch (\LengthException) {
			return new JSONResponse([], Http::STATUS_INSUFFICIENT_STORAGE);
		} catch (\UnexpectedValueException) {
			return new JSONResponse([], Http::STATUS_BAD_REQUEST);
		} finally {
			$this->session->setVolatileActiveUser($before);
		}
	}

	/**
	 * Look and then write, without another phone in between: that one gets 423 and tries again (ui/common/cloudmenu.js). The lock has a
	 * name of its own, because Nextcloud takes the lock of the file itself while it writes. A write through WebDAV does not wait for it.
	 * @param \Closure(): Response $do
	 */
	private function alone(int $id, \Closure $do): Response {
		$lock = 'files/' . md5(Application::APP_ID . '/direct/' . $id);
		$this->locks->acquireLock($lock, ILockingProvider::LOCK_EXCLUSIVE);
		try {
			return $do();
		} finally {
			$this->locks->releaseLock($lock, ILockingProvider::LOCK_EXCLUSIVE);
		}
	}

	private function plan(mixed $node): bool {
		return $node instanceof File && str_ends_with($node->getName(), Application::EXT);
	}

	private function find(Folder $folder, int $id): File {
		foreach ($folder->getById($id) as $node) {
			if ($this->plan($node) && $node->getParent()->getPath() === $folder->getPath()) {
				return $node;
			}
		}
		throw new NotFoundException();
	}

	private function rev(File $plan): string {
		return '"' . $plan->getEtag() . '"';
	}

	private function about(File $plan, IUser $user): array {
		$owner = $plan->getOwner();
		return ['id' => (string)$plan->getId(), 'name' => $plan->getName(), 'rev' => $this->rev($plan), 'time' => $plan->getMTime() * 1000, 'writable' => $plan->isUpdateable(),
			'owner' => $owner !== null && $owner->getUID() !== $user->getUID() ? $owner->getDisplayName() : null];
	}

	/** What the page sent: a plan is one JSON object. */
	private function body(Folder $folder): string {
		$text = (string)file_get_contents('php://input');
		if (!str_starts_with($text, '{') || !json_validate($text)) {
			throw new \UnexpectedValueException();
		}
		$this->room($folder, $text);
		return $text;
	}

	private function room(Folder $folder, string $data): void {
		$free = $folder->getFreeSpace();
		if ($free >= 0 && $free < strlen($data)) { // below zero: not known, or no limit
			throw new \LengthException();
		}
	}

	/** name.ext, name (2).ext … until one is free. */
	private function free(Folder $folder, string $name): string {
		if ($name !== basename($name) || !str_ends_with($name, Application::EXT) || $name === Application::EXT) {
			throw new \UnexpectedValueException();
		}
		$start = substr($name, 0, -strlen(Application::EXT));
		for ($n = 2; $folder->nodeExists($name); $n++) {
			$name = $start . ' (' . $n . ')' . Application::EXT;
		}
		return $name;
	}
}
